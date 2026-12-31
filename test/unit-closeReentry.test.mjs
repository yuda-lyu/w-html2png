import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { mock } from 'node:test'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import WHtml2png from '../src/WHtml2png.mjs'
import { installFake, makeGate, makeTracer } from './tools/fakeChromium.mjs'


//規則R17第4點: 逾時當下或其後5秒內由原流程關閉完成之頁面視為關頁成功, 不牽連同一瀏覽器之其他呼叫; 遲遲關不掉者仍關閉瀏覽器
//規則R12第5點: 關閉世代先於讀取任何選項記下, 選項之存取器與警告之回調內呼叫WHtml2png.close()者亦中止本次呼叫
//規則R12第5點、R17第6點、R26第3點: browser-close-start之回呼內呼叫WHtml2png.close()者共用同一次關閉, 已中止之呼叫不詢問funRetry
//以假playwright瀏覽器與閘門控制先後, 計時以假時鐘(node:test mock.timers)推進
let fdTest = path.resolve('./test/_tmp/closeReentry')
let exe = process.execPath //executablePath只需為存在之檔案(BrowserType已取代, 不會執行)
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))
let flush = async () => { //讓microtask與已排入之I/O回呼跑完(setImmediate不被假時鐘取代)
    for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setImmediate(resolve))
    }
}
let tick = async (ms) => {
    mock.timers.tick(ms)
    await flush()
}
let msgAborted = 'aborted by WHtml2png.close() in WHtml2png.close()\n'
let msgNewPage = 'context.newPage() failed (Error) in context.newPage()\n'
let pngFake = Buffer.from('fake-png').toString('base64')


describe('unit-closeReentry', function() {

    this.timeout(20000)

    let env = null
    let unhandled = []
    let onUnhandled = (err) => {
        unhandled.push(String(err))
    }

    before(function() {
        process.on('unhandledRejection', onUnhandled)
        mock.timers.enable({ apis: ['setTimeout'] }) //整檔只啟用一次, 理由見unit-timeoutFake
        fs.rmSync(fdTest, { recursive: true, force: true })
        fs.mkdirSync(fdTest, { recursive: true })
    })

    after(function() {
        mock.timers.reset()
        process.off('unhandledRejection', onUnhandled)
        fs.rmSync(fdTest, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    beforeEach(function() {
        unhandled = []
        env = installFake({ pid: null })
        getOptReader.resetWarned()
    })

    afterEach(async function() {
        await env.releaseAll()
        await WHtml2png.close()
        env.restore()
        await flush()
        assert.deepEqual(unhandled, [], 'unhandled rejection')
    })

    let call = (html, opt = {}) => WHtml2png(100, 50, 1, html, { mode: 'alive', executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest, funLog: () => {}, ...opt })


    describe('關頁與逾時同時發生(R17第4點)', function() {

        //closing, 起第一張圖並停在原流程之page.close(): 該頁之關閉由finish放行; close2為其後(逾時處置)再呼叫page.close()之行為
        //回傳{ pm, tr, page, finish, n }; finish放行後頁面即關閉, 原流程於下一輪microtask登記已關閉; n.close為page.close()之呼叫次數
        let closing = async (opt = {}, close2 = null) => {
            let gate = makeGate()
            let n = { close: 0 }
            let tr = makeTracer()
            let out = { tr, n, page: null, finish: null }
            out.pm = settle(call('<div>first-job</div>', {
                timeout: 1000,
                ...opt,
                onTrace: (e) => {
                    if (e.type === 'step' && e.step === 'page.close()') {
                        let page = env.launches[0].pages[0]
                        let close0 = page.close.bind(page)
                        out.page = page
                        out.finish = () => {
                            close0()
                            gate.resolve()
                        }
                        page.close = () => {
                            n.close++
                            return n.close === 1 ? gate.pm : close2()
                        }
                    }
                    tr.onTrace(e)
                    if (opt.onTrace) {
                        opt.onTrace(e, out)
                    }
                },
            }))
            await tr.wait('step', (e) => e.step === 'page.close()')
            await flush()
            return out
        }

        //shooting, 同一瀏覽器之第二張圖, 停在截圖步驟(該瀏覽器關閉即以錯誤結束, 同playwright)
        let shooting = async () => {
            let gate = makeGate()
            let entered = makeGate()
            env.launches[0].cfg.screenshot = (pg) => {
                entered.resolve()
                return pg.pending(gate.pm)
            }
            let pm = settle(call('<div>second-job</div>'))
            await entered.pm
            return { pm, gate }
        }

        //spec: 逾時處置於關頁動作執行時判定: 已由原流程關閉者視為成功, 不關瀏覽器, 不重複關閉該頁
        it('逾時當下原流程之關頁完成: 該張回報逾時, 同一瀏覽器之另一張照常出圖', async function() {
            let a = await closing({
                onTrace: (e, out) => {
                    if (e.type === 'timeout') {
                        out.finish() //其後之microtask先清空頁面參照, 才輪到逾時處置之關頁動作
                    }
                },
            })
            let b = await shooting()
            await tick(1000)
            assert.deepEqual(await a.pm, { ok: false, e: 'timeout[1000ms] in page.close()' })
            assert.deepEqual(a.tr.of('page-close').map((e) => e.closed), [true])
            assert.equal(a.n.close, 1)
            assert.equal(env.launches[0].calls.close, 0)
            b.gate.resolve(Buffer.from('fake-png'))
            assert.deepEqual(await b.pm, { ok: true, v: pngFake })
            assert.equal(env.launches.length, 1)
        })

        //spec: 同上, 逾時處置所下之關頁本身沒有結果, 而原流程於限時內關閉完成
        it('逾時後5秒內原流程之關頁才完成(逾時處置之關頁未返回): 視為關頁成功, 另一張照常出圖', async function() {
            let a = await closing({}, () => new Promise(() => {}))
            let b = await shooting()
            await tick(1000)
            assert.equal(a.n.close, 2) //前提: 逾時處置已下關頁而未返回
            a.finish()
            await tick(5000)
            assert.deepEqual(await a.pm, { ok: false, e: 'timeout[1000ms] in page.close()' })
            assert.deepEqual(a.tr.of('page-close').map((e) => e.closed), [true])
            assert.equal(env.launches[0].calls.close, 0)
            b.gate.resolve(Buffer.from('fake-png'))
            assert.deepEqual(await b.pm, { ok: true, v: pngFake })
        })

        //spec: 關頁遲遲不完成者屬瀏覽器層問題, 仍關閉瀏覽器
        it('關頁遲遲不完成: 限時5秒後關閉瀏覽器, 同一瀏覽器之另一張失敗', async function() {
            let a = await closing({}, () => new Promise(() => {}))
            let b = await shooting()
            await tick(1000)
            assert.equal(env.launches[0].calls.close, 0)
            await tick(4999)
            assert.equal(env.launches[0].calls.close, 0)
            await tick(1)
            assert.deepEqual(await a.pm, { ok: false, e: 'timeout[1000ms] in page.close() (browser closed)' })
            assert.deepEqual(a.tr.of('page-close').map((e) => e.closed), [false])
            assert.equal(env.launches[0].calls.close, 1)
            assert.deepEqual(await b.pm, { ok: false, e: 'page.screenshot() failed (Error) in fun(page)\n' })
        })

        //spec: 逾時處置之關頁以錯誤結束而原流程亦未關閉者, 立即關閉瀏覽器(不等滿5秒)
        it('逾時處置之關頁以錯誤結束而頁面未關閉: 關閉瀏覽器', async function() {
            let a = await closing({}, () => Promise.reject(new Error('fake close failed')))
            await tick(1000)
            assert.deepEqual(await a.pm, { ok: false, e: 'timeout[1000ms] in page.close() (browser closed)' })
            assert.equal(env.launches[0].calls.close, 1)
        })

        //spec: single之瀏覽器為該次專屬, 照常釋放; 頁面層逾時不附註瀏覽器之處置
        it('single: 逾時當下原流程之關頁完成: 訊息不附註瀏覽器已關閉, 瀏覽器照常釋放一次', async function() {
            let a = await closing({
                mode: 'single',
                onTrace: (e, out) => {
                    if (e.type === 'timeout') {
                        out.finish()
                    }
                },
            })
            await tick(1000)
            assert.deepEqual(await a.pm, { ok: false, e: 'timeout[1000ms] in page.close()' })
            assert.equal(env.launches[0].calls.close, 1)
        })

    })


    describe('讀取選項期間呼叫WHtml2png.close()(R12第5點)', function() {

        //spec: 於第一個與最後一個讀取之鍵、與路徑鍵之存取器內呼叫, 皆中止該次呼叫而不啟動瀏覽器
        for (let [key, v] of [['mode', 'alive'], ['fdHtml', undefined], ['funLog', undefined]]) {
            it(`opt.${key}之存取器內呼叫: 該次呼叫不啟動瀏覽器, 以已中止結束; 其後之呼叫照常`, async function() {
                let pmClose = null
                let opt = { mode: 'alive', executablePath: exe, retry: 3, fdErr: fdTest }
                Object.defineProperty(opt, key, {
                    enumerable: true,
                    get: () => {
                        pmClose = WHtml2png.close()
                        return v
                    },
                })
                let r = await settle(WHtml2png(100, 50, 1, '<div>x</div>', opt))
                await pmClose
                assert.deepEqual(r, { ok: false, e: msgAborted })
                assert.equal(env.launches.length, 0)
                assert.deepEqual(await settle(call('<div>y</div>')), { ok: true, v: pngFake })
                assert.equal(env.launches.length, 1)
            })
        }

        //spec: 無效值之警告交opt.funLog, 屬讀取選項期間之回調, 處置同存取器
        it('無效值警告之funLog內呼叫: 該次呼叫不啟動瀏覽器, 以已中止結束', async function() {
            let msgs = []
            let r = await settle(call('<div>x</div>', {
                debug: true,
                retry: 'x-retry',
                funLog: (msg) => {
                    msgs.push(msg)
                    WHtml2png.close()
                },
            }))
            assert.deepEqual(msgs, ['[w-html2png] invalid opt.retry: must be an integer from 1 to 4294967295, using default 3'])
            assert.deepEqual(r, { ok: false, e: msgAborted })
            assert.equal(env.launches.length, 0)
        })

        //spec: single不受WHtml2png.close()影響
        it('single: 存取器內呼叫者照常出圖', async function() {
            let r = await settle(WHtml2png(100, 50, 1, '<div>x</div>', {
                executablePath: exe,
                retry: 1,
                get fdHtml() {
                    WHtml2png.close()
                    return undefined
                },
            }))
            assert.deepEqual(r, { ok: true, v: pngFake })
        })

    })


    describe('browser-close-start之回呼內呼叫WHtml2png.close()', function() {

        //spec: 共用同一次關閉(底層只關閉一次), close()等待該次關閉完成; 已中止者不詢問funRetry、不再試, 訊息保留該次之失敗原因並註明已中止
        it('開頁失敗而作廢瀏覽器時: 底層只關閉一次, close()等待其完成, 不詢問funRetry', async function() {
            env.cfg.newPage = 'fail'
            env.cfg.close = 'hang'
            let nAsk = 0
            let closed = false
            let pmClose = null
            let tr = makeTracer()
            let pm = settle(call('<div>x</div>', {
                timeout: 30000,
                retry: 2,
                funRetry: () => {
                    nAsk++
                    return true
                },
                onTrace: (e) => {
                    tr.onTrace(e)
                    if (e.type === 'browser-close-start') {
                        pmClose = WHtml2png.close().then(() => {
                            closed = true
                        })
                    }
                },
            }))
            await tr.wait('browser-close-start')
            await flush()
            assert.equal(closed, false) //底層尚未關閉完成
            env.launches[0].gates.close.resolve()
            assert.deepEqual(await pm, { ok: false, e: msgNewPage + msgAborted })
            await pmClose
            assert.equal(env.launches[0].calls.close, 1)
            assert.equal(tr.of('browser-close-start').length, 1)
            assert.equal(tr.of('retry').length, 0)
            assert.equal(nAsk, 0)
            assert.equal(env.launches.length, 1)
        })

        //spec: 同上, 關閉由逾時之瀏覽器層處置(R17第5點)發起
        it('開頁卡住而逾時: 底層只關閉一次, 不詢問funRetry, 不再試', async function() {
            env.cfg.newPage = 'hang'
            let nAsk = 0
            let pmClose = null
            let tr = makeTracer()
            let pm = settle(call('<div>x</div>', {
                timeout: 1000,
                retry: 2,
                funRetry: () => {
                    nAsk++
                    return true
                },
                onTrace: (e) => {
                    tr.onTrace(e)
                    if (e.type === 'browser-close-start') {
                        pmClose = WHtml2png.close()
                    }
                },
            }))
            await tr.wait('step', (e) => e.step === 'context.newPage()')
            await flush()
            await tick(1000)
            assert.deepEqual(await pm, { ok: false, e: 'timeout[1000ms] in context.newPage() (browser closed)' })
            await pmClose
            assert.equal(env.launches[0].calls.close, 1)
            assert.equal(nAsk, 0)
            assert.equal(tr.of('attempt').length, 1)
        })

        //對照: 回呼內未呼叫close()者照常詢問funRetry
        it('回呼內未呼叫close(): 詢問funRetry一次, 回傳false即以該次之失敗結束', async function() {
            env.cfg.newPage = 'fail'
            let asked = []
            let r = await settle(call('<div>x</div>', {
                timeout: 30000,
                retry: 2,
                funRetry: (err, info) => {
                    asked.push([err, info.attempt, info.retry])
                    return false
                },
            }))
            assert.deepEqual(r, { ok: false, e: msgNewPage })
            assert.deepEqual(asked, [[msgNewPage, 1, 2]])
            assert.equal(env.launches[0].calls.close, 1)
        })

    })

})
