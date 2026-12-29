import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { mock } from 'node:test'
import WHtml2png from '../src/WHtml2png.mjs'
import { installFake, makeTracer } from './tools/fakeChromium.mjs'


//規則R26: opt.funRetry(err, { attempt, retry })於每次失敗後而尚有剩餘次數時同步呼叫, 恰回傳false者立即以該次之失敗結束; 其他回傳值與拋錯皆繼續重試; 未給者流程不變
//以假playwright瀏覽器造失敗, 重試前之5秒等待以假時鐘(node:test mock.timers)推進
let fdTest = path.resolve('./test/_tmp/funRetry')
let html = '<div>x</div>'
let exe = process.execPath //executablePath只需為存在之檔案(BrowserType已取代, 不會執行)
let msgShot = 'page.screenshot() failed (Error) in fun(page)\n'
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }))
let flush = () => new Promise((resolve) => setImmediate(resolve))


describe('unit-funRetry', function() {

    this.timeout(60000)

    let env = null

    before(function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        fs.mkdirSync(fdTest, { recursive: true })
        mock.timers.enable({ apis: ['setTimeout'] })
    })

    after(function() {
        mock.timers.reset()
        fs.rmSync(fdTest, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    beforeEach(function() {
        env = installFake({ pid: null, screenshot: 'reject' })
    })

    afterEach(async function() {
        await env.releaseAll()
        await WHtml2png.close()
        env.restore()
    })

    //run, 出圖並於每次等待重試時推進5秒, 回傳結果與事件
    let run = async (opt) => {
        let tr = makeTracer()
        let pm = settle(WHtml2png(100, 50, 1, html, { mode: 'alive', executablePath: exe, fdHtml: fdTest, fdErr: fdTest, funLog: () => {}, onTrace: tr.onTrace, ...opt }))
        for (let n = 1; ; n++) {
            let x = await Promise.race([tr.waitCount('retry', n).then(() => 'retry'), pm.then(() => 'done')])
            if (x === 'done') {
                break
            }
            await flush()
            mock.timers.tick(5000)
        }
        return { r: await pm, attempts: tr.of('attempt').length, retries: tr.of('retry').length }
    }

    for (let mode of ['single', 'alive']) {

        it(`${mode}: 回傳false: 立即以該次之失敗結束, 不等待亦不再嘗試`, async function() {
            let calls = []
            let { r, attempts, retries } = await run({
                mode,
                retry: 3,
                funRetry: (...args) => {
                    calls.push(args)
                    return false
                },
            })
            assert.deepEqual(r, { ok: false, e: msgShot })
            assert.deepEqual([attempts, retries], [1, 0])
            assert.deepEqual(calls, [[msgShot, { attempt: 1, retry: 3 }]]) //err同reject之字串(固定訊息, 不含外部原錯誤); 第二引數為第幾次與總次數
        })

    }

    it('第二次失敗才回傳false: 共嘗試2次, 以第二次之失敗結束', async function() {
        let calls = []
        let n = 0
        env.cfg.screenshot = () => {
            n++
            throw n === 1 ? new TypeError('first') : new RangeError('second')
        }
        let { r, attempts } = await run({
            retry: 4,
            funRetry: (err, info) => {
                calls.push([err, info.attempt, info.retry])
                return info.attempt < 2
            },
        })
        assert.deepEqual(r, { ok: false, e: 'page.screenshot() failed (RangeError) in fun(page)\n' })
        assert.equal(attempts, 2)
        assert.deepEqual(calls, [['page.screenshot() failed (TypeError) in fun(page)\n', 1, 4], ['page.screenshot() failed (RangeError) in fun(page)\n', 2, 4]])
    })

    //spec: R26 只有布林false為不再試, 其餘皆繼續
    let others = [
        ['true', () => true],
        ['undefined', () => undefined],
        ['null', () => null],
        ['0', () => 0],
        ['空字串', () => ''],
        ['字串false', () => 'false'],
        ['NaN', () => NaN],
        ['new Boolean(false)', () => Object(false)],
        ['解析為false之Promise', () => Promise.resolve(false)],
        ['被拒絕之Promise', () => Promise.reject(new Error('fake funRetry rejected'))],
        ['拋錯', () => {
            throw new Error('fake funRetry failed')
        }],
    ]
    for (let [name, f] of others) {
        it(`${name}: 視為繼續重試, 用完全部次數; 最後一次失敗後不再詢問`, async function() {
            let got = []
            let onUnhandled = (reason) => {
                got.push(String(reason))
            }
            process.on('unhandledRejection', onUnhandled) //mocha不把案內之未處理拒絕判為失敗, 故自行收集
            let asked = []
            try {
                let { r, attempts, retries } = await run({
                    retry: 3,
                    funRetry: (err, info) => {
                        asked.push(info.attempt)
                        return f(err)
                    },
                })
                await flush()
                await flush()
                assert.deepEqual(r, { ok: false, e: msgShot })
                assert.deepEqual([attempts, retries], [3, 2])
                assert.deepEqual(asked, [1, 2])
            }
            finally {
                process.off('unhandledRejection', onUnhandled)
            }
            assert.deepEqual(got, [])
        })
    }

    it('出圖成功者不呼叫; retry為1者不呼叫(沒有剩餘次數)', async function() {
        let n = 0
        let funRetry = () => {
            n++
            return false
        }
        let a = await run({ retry: 1, funRetry })
        assert.deepEqual(a.r, { ok: false, e: msgShot })
        env.launches[0].cfg.screenshot = 'ok'
        let b = await run({ retry: 3, funRetry })
        assert.equal(b.r.ok, true, b.r.e)
        assert.equal(n, 0)
    })

    it('非函數者視為未給: 用完全部次數', async function() {
        let { attempts } = await run({ retry: 2, funRetry: false })
        assert.equal(attempts, 2)
    })

    it('逾時之失敗亦詢問, err為該次之逾時訊息', async function() {
        let hang = () => false
        hang.fake = 'hang'
        let calls = []
        let tr = makeTracer()
        let pm = settle(WHtml2png(100, 50, 1, html, {
            mode: 'alive',
            executablePath: exe,
            retry: 3,
            timeout: 1000,
            funPageWait: hang,
            onTrace: tr.onTrace,
            funRetry: (err) => {
                calls.push(err)
                return false
            },
        }))
        await tr.wait('step', (e) => e.step === 'funPageWait')
        mock.timers.tick(1000)
        assert.deepEqual(await pm, { ok: false, e: 'timeout[1000ms] in funPageWait' })
        assert.deepEqual(calls, ['timeout[1000ms] in funPageWait'])
    })

    it('瀏覽器層錯誤而回傳false: 仍作廢該瀏覽器, 下一次呼叫啟動新瀏覽器(R12)', async function() {
        Object.assign(env.cfg, { newPage: 'fail', screenshot: 'ok' })
        let { r, attempts } = await run({ retry: 3, funRetry: () => false })
        assert.deepEqual(r, { ok: false, e: 'context.newPage() failed (Error) in context.newPage()\n' })
        assert.equal(attempts, 1)
        env.cfg.newPage = 'ok'
        let b = await run({ retry: 1 })
        assert.equal(b.r.ok, true, b.r.e)
        assert.equal(env.launches.length, 2)
    })

    it('瀏覽器層錯誤於作廢之後才詢問: 回呼內隨即再出圖者取用新瀏覽器而成功(R26第4點、R12)', async function() {
        Object.assign(env.cfg, { newPage: 'fail', screenshot: 'ok' })
        let pm2 = null
        let { r } = await run({
            retry: 2,
            funRetry: () => {
                env.cfg.newPage = 'ok' //只影響其後啟動之瀏覽器, 故障者仍無法開頁
                pm2 = settle(WHtml2png(100, 50, 1, html, { mode: 'alive', executablePath: exe, fdHtml: fdTest, fdErr: fdTest, retry: 1, funLog: () => {} }))
                return false
            },
        })
        assert.deepEqual(r, { ok: false, e: 'context.newPage() failed (Error) in context.newPage()\n' })
        let r2 = await pm2
        assert.equal(r2.ok, true, r2.e)
        assert.equal(env.launches.length, 2)
    })

    it('回呼內呼叫WHtml2png.close()而回傳true: 依close()之既有行為中止, 不再嘗試(R12)', async function() {
        let { r, attempts, retries } = await run({
            retry: 3,
            funRetry: () => {
                WHtml2png.close()
                return true
            },
        })
        assert.deepEqual(r, { ok: false, e: `${msgShot}aborted by WHtml2png.close() in WHtml2png.close()\n` })
        assert.deepEqual([attempts, retries], [1, 0])
    })

})
