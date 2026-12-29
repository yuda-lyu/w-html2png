import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import v8 from 'v8'
import vm from 'vm'
import assert from 'assert/strict'
import WHtml2png from '../src/WHtml2png.mjs'
import { installFake, makeTracer } from './tools/fakeChromium.mjs'


//規則R17第7點: 逾時後不因使用端之Promise(funGetUrl所回傳, 可能永不完成且每次回傳同一個)而保留該次嘗試之網頁內容、選項與回調
//以WeakRef驗: 呼叫端不再持有後, 經垃圾回收即應釋放; 瀏覽器為假playwright瀏覽器(funGetUrl階段尚未取用瀏覽器)
let fdTest = path.resolve('./test/_tmp/urlDetach')
let exe = process.execPath //executablePath只需為存在之檔案(BrowserType已取代, 不會執行)
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }))
let turn = () => new Promise((resolve) => setImmediate(resolve))


describe('unit-urlDetach', function() {

    this.timeout(60000)

    let env = null
    let gc = null

    before(function() {
        v8.setFlagsFromString('--expose-gc')
        gc = vm.runInNewContext('gc')
        fs.rmSync(fdTest, { recursive: true, force: true })
        fs.mkdirSync(fdTest, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    beforeEach(function() {
        env = installFake({ pid: null })
    })

    afterEach(async function() {
        await env.releaseAll()
        await WHtml2png.close()
        env.restore()
    })

    //drawOnce, 獨立函數, 使其區域變數於返回後不再持有選項之回調; 回傳各回調之WeakRef
    let drawOnce = async (pmUrl, mode) => {
        let onTrace = () => {}
        let funPageWait = () => true
        let funRetry = () => false
        let funLog = () => {}
        let refs = [onTrace, funPageWait, funRetry, funLog].map((f) => new WeakRef(f))
        let r = await settle(WHtml2png(100, 50, 1, '<div>x</div>', { mode, executablePath: exe, retry: 1, timeout: 30, fdHtml: fdTest, fdErr: fdTest, funGetUrl: () => pmUrl, onTrace, funPageWait, funRetry, funLog }))
        assert.deepEqual(r, { ok: false, e: 'timeout[30ms] in funGetUrl' }) //前提: 於等待funGetUrl時逾時
        return refs
    }

    //drawRetryOnce, 同drawOnce, 改以截圖失敗而使funRetry回傳pmRetry; 回調內呼叫WHtml2png.close()使其不等5秒即結束
    let drawRetryOnce = async (pmRetry) => {
        let onTrace = () => {}
        let funPageWait = () => true
        let funRetry = () => {
            WHtml2png.close()
            return pmRetry
        }
        let funLog = () => {}
        let refs = [onTrace, funPageWait, funRetry, funLog].map((f) => new WeakRef(f))
        let r = await settle(WHtml2png(100, 50, 1, '<div>x</div>', { mode: 'alive', executablePath: exe, retry: 2, fdHtml: fdTest, fdErr: fdTest, onTrace, funPageWait, funRetry, funLog }))
        assert.deepEqual(r, { ok: false, e: 'page.screenshot() failed (Error) in fun(page)\naborted by WHtml2png.close() in WHtml2png.close()\n' }) //前提: 已詢問funRetry
        return refs
    }

    //assertFreed, 垃圾回收後refs所指者應皆已釋放
    let assertFreed = async (refs) => {
        let left = () => refs.filter((r) => r.deref() !== undefined).length
        for (let i = 0; i < 30; i++) {
            await turn() //WeakRef取用過者於本輪事件結束前不回收
            gc()
            await turn()
            if (left() === 0) {
                break
            }
        }
        assert.equal(left(), 0, `仍被保留${left()}/${refs.length}`)
    }

    for (let mode of ['single', 'alive']) {

        it(`${mode}: funGetUrl每次回傳同一個永不完成之Promise, 逾時後該次嘗試之選項與回調皆可回收`, async function() {
            let pmUrl = new Promise(() => {}) //使用端持有, 於本案期間不回收
            let refs = []
            for (let i = 0; i < 4; i++) {
                refs.push(...await drawOnce(pmUrl, mode))
            }
            await assertFreed(refs)
            assert.equal(pmUrl instanceof Promise, true) //對照: 外部Promise仍由使用端持有
        })

    }

    it('funRetry每次回傳同一個永不完成之Promise, 結束後該次呼叫之選項與回調皆可回收', async function() {
        env.cfg.screenshot = 'reject'
        let pmRetry = new Promise(() => {}) //使用端持有, 於本案期間不回收
        let refs = []
        for (let i = 0; i < 4; i++) {
            refs.push(...await drawRetryOnce(pmRetry))
        }
        env.launches.length = 0 //替身自身所記之瀏覽器(含頁面所收之回調)不計
        await assertFreed(refs)
        assert.equal(pmRetry instanceof Promise, true)
    })

    it('逾時當下即放棄該次嘗試(cancelled事件), 不取用瀏覽器, 不留html暫存檔', async function() {
        let tr = makeTracer()
        let r = await settle(WHtml2png(100, 50, 1, '<div>x</div>', { mode: 'alive', executablePath: exe, retry: 1, timeout: 30, fdHtml: fdTest, fdErr: fdTest, funGetUrl: () => new Promise(() => {}), onTrace: tr.onTrace }))
        assert.equal(r.e, 'timeout[30ms] in funGetUrl')
        await tr.wait('cancelled')
        assert.deepEqual(tr.of('cancelled').map((e) => [e.attempt, e.step]), [[1, 'funGetUrl']])
        assert.equal(env.launches.length, 0)
        assert.deepEqual(fs.readdirSync(fdTest), [])
    })

    for (let [name, end] of [['完成', (g) => g.resolve('http://127.0.0.1/late')], ['被拒絕', (g) => g.reject(new Error('fake late reject'))]]) {
        it(`逾時後使用端之Promise才${name}: 不再往下進行, 亦無未處理之拒絕`, async function() {
            let got = []
            let onUnhandled = (reason) => {
                got.push(String(reason))
            }
            process.on('unhandledRejection', onUnhandled) //mocha不把案內之未處理拒絕判為失敗, 故自行收集
            try {
                let g = {}
                let pmUrl = new Promise((resolve, reject) => {
                    Object.assign(g, { resolve, reject })
                })
                let tr = makeTracer()
                let r = await settle(WHtml2png(100, 50, 1, '<div>x</div>', { mode: 'alive', executablePath: exe, retry: 1, timeout: 30, fdHtml: fdTest, fdErr: fdTest, funGetUrl: () => pmUrl, onTrace: tr.onTrace }))
                assert.equal(r.e, 'timeout[30ms] in funGetUrl')
                await tr.wait('cancelled')
                let n = tr.events.length
                end(g)
                await turn()
                await turn()
                assert.equal(tr.events.length, n)
                assert.equal(env.launches.length, 0)
            }
            finally {
                process.off('unhandledRejection', onUnhandled)
            }
            assert.deepEqual(got, [])
        })
    }

    it('未逾時者照常採用其結果: 解析為網址者以goto載入, 被拒絕者為該次失敗', async function() {
        let opt = { mode: 'alive', executablePath: exe, retry: 1, timeout: 30000, fdHtml: fdTest, fdErr: fdTest, funLog: () => {} }
        let r1 = await settle(WHtml2png(100, 50, 1, '<div>x</div>', { ...opt, funGetUrl: async () => 'http://127.0.0.1/ok' }))
        assert.equal(r1.ok, true, r1.e)
        assert.deepEqual([env.launches[0].calls.goto, env.launches[0].calls.setContent], [1, 0])
        let fail = async () => {
            throw new Error('fail-on-purpose')
        }
        let r2 = await settle(WHtml2png(100, 50, 1, '<div>x</div>', { ...opt, funGetUrl: fail }))
        assert.deepEqual(r2, { ok: false, e: 'fail-on-purpose in funGetUrl(fpHtml)\n' })
    })

})
