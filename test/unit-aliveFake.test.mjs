import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { mock } from 'node:test'
import WHtml2png from '../src/WHtml2png.mjs'
import { installFake, makeGate, makeTracer } from './tools/fakeChromium.mjs'


//規則R12: alive模式之世代作廢、WHtml2png.close()後不再取用瀏覽器、重試前之等待可由close()結束、斷線時清除閒置計時器
//以假playwright瀏覽器控制失敗與卡住之時點, 一律以opt.onTrace事件或閘門同步; 重試前之5秒等待以假時鐘(node:test mock.timers)推進
let fdTest = path.resolve('./test/_tmp/aliveFake')
let html = '<div>x</div>'
let exe = process.execPath //executablePath只需為存在之檔案(BrowserType已取代, 不會執行)
let call = (opt = {}) => WHtml2png(100, 50, 1, html, { mode: 'alive', executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest, funLog: () => {}, ...opt })
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))
let flush = async () => { //讓microtask與已排入之I/O回呼跑完(setImmediate不被假時鐘取代)
    for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setImmediate(resolve))
    }
}
let msgAborted = 'aborted by WHtml2png.close() in WHtml2png.close()\n'
let msgNewPage = 'context.newPage() failed (Error) in context.newPage()\n'

//watchTimers, 記錄ms符合之計時器中尚未清除者(以全域setTimeout、clearTimeout之包裝, 不以延時偵測)
let watchTimers = (test) => {
    let set0 = globalThis.setTimeout
    let clear0 = globalThis.clearTimeout
    let live = new Set()
    let n = { set: 0 }
    globalThis.setTimeout = (fn, ms, ...args) => {
        let t = set0((...a) => {
            live.delete(t)
            fn(...a)
        }, ms, ...args)
        if (test(ms)) {
            n.set++
            live.add(t)
        }
        return t
    }
    globalThis.clearTimeout = (t) => {
        live.delete(t)
        clear0(t)
    }
    return {
        live,
        n,
        restore: () => {
            globalThis.setTimeout = set0
            globalThis.clearTimeout = clear0
        },
    }
}


describe('unit-aliveFake', function() {

    this.timeout(60000)

    let env = null

    before(function() {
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

    //drawing, 於第一個瀏覽器起一個停在截圖步驟之呼叫(截圖待自己之閘門放行, 瀏覽器已關閉則以錯誤結束, 同playwright), 回傳{ pm, gate }; 其後之呼叫截圖照常
    let drawing = async () => {
        let gate = makeGate()
        let tr = makeTracer()
        let cfg = env.launches.length > 0 ? env.launches[0].cfg : env.cfg //各瀏覽器於啟動時複製env.cfg
        cfg.screenshot = (pg) => gate.pm.then(() => {
            if (!pg.b.isConnected()) {
                throw new Error('Target page, context or browser has been closed')
            }
            return Buffer.from('fake-png')
        })
        let pm = settle(call({ onTrace: tr.onTrace }))
        await tr.wait('step', (e) => e.step === 'page.screenshot()')
        await flush() //截圖已被呼叫
        env.cfg.screenshot = 'ok'
        env.launches[0].cfg.screenshot = 'ok'
        return { pm, gate }
    }


    describe('WHtml2png.close()於事件回呼內被呼叫: 該次呼叫不再啟動或取用瀏覽器(R12)', function() {

        for (let timeout of [undefined, 60000]) {
            let tag = timeout === undefined ? '未給timeout' : '給了timeout'

            it(`步驟strategy.acquire(${tag}): 不啟動瀏覽器, 以已中止結束`, async function() {
                let logs = []
                let pmClose = null
                let r = await settle(call({
                    timeout,
                    retry: 3,
                    funLog: (label) => logs.push(label),
                    onTrace: (e) => {
                        if (e.type === 'step' && e.step === 'strategy.acquire') {
                            pmClose = WHtml2png.close()
                        }
                    },
                }))
                await pmClose
                assert.strict.equal(r.e, msgAborted) //close()前已開始之呼叫不再啟動瀏覽器, 亦不重試
                assert.strict.equal(env.launches.length, 0)
                assert.strict.deepStrictEqual(logs, []) //由close()中止, 非步驟失敗, 不交診斷出口
            })

            it(`步驟context.newPage()(${tag}): 不於已關閉之瀏覽器開頁, 以已中止結束`, async function() {
                let logs = []
                let pmClose = null
                let r = await settle(call({
                    timeout,
                    retry: 3,
                    funLog: (label) => logs.push(label),
                    onTrace: (e) => {
                        if (e.type === 'step' && e.step === 'context.newPage()') {
                            pmClose = WHtml2png.close()
                        }
                    },
                }))
                await pmClose
                assert.strict.equal(r.e, msgAborted)
                assert.strict.equal(env.launches.length, 1) //未重試
                assert.strict.equal(env.launches[0].calls.newPage, 0)
                assert.strict.equal(env.launches[0].isConnected(), false)
                assert.strict.deepStrictEqual(logs, [])
            })
        }

        it('attempt事件: 不寫html暫存檔, 不呼叫funGetUrl, 以已中止結束', async function() {
            let steps = []
            let n = 0
            let r = await settle(call({
                retry: 3,
                funGetUrl: () => {
                    n++
                    return null
                },
                onTrace: (e) => {
                    if (e.type === 'attempt') {
                        WHtml2png.close()
                    }
                    if (e.type === 'step') {
                        steps.push(e.step)
                    }
                },
            }))
            assert.strict.equal(r.e, msgAborted)
            assert.strict.equal(n, 0)
            assert.strict.deepStrictEqual(steps, []) //未進入任何步驟
            assert.strict.equal(env.launches.length, 0)
        })

        it('funGetUrl執行期間: 不啟動瀏覽器, 以已中止結束, 刪除html暫存檔', async function() {
            let fpHtml = null
            let r = await settle(call({
                retry: 3,
                funGetUrl: async (fp) => {
                    fpHtml = fp
                    await WHtml2png.close()
                    return 'http://127.0.0.1:9/x'
                },
            }))
            assert.strict.equal(r.e, msgAborted)
            assert.strict.equal(env.launches.length, 0)
            assert.strict.equal(fs.existsSync(fpHtml), false)
        })

        it('已有常駐瀏覽器時: close()關閉之, 不另啟動新者', async function() {
            let r1 = await settle(call())
            assert.strict.equal(r1.ok, true, r1.e)
            let r2 = await settle(call({
                onTrace: (e) => {
                    if (e.type === 'step' && e.step === 'strategy.acquire') {
                        WHtml2png.close()
                    }
                },
            }))
            assert.strict.equal(r2.e, msgAborted)
            assert.strict.deepStrictEqual(env.launches.map((b) => b.isConnected()), [false])
        })

    })


    describe('瀏覽器層錯誤: 不論是否還有重試次數, 該世代皆作廢; 使用中之其他呼叫不中斷(R12)', function() {

        for (let [name, cfg, e] of [
            ['context.newPage()', { newPage: 'fail' }, msgNewPage],
            ['browser.newContext()', { fail: { newContext: true } }, 'browser.newContext() failed (Error) in strategy.acquire\n'],
        ]) {
            for (let timeout of [undefined, 60000]) {
                it(`retry:1而${name}失敗(${timeout === undefined ? '未給timeout' : '給了timeout'}): 關閉該瀏覽器, 下一次呼叫啟動新瀏覽器並成功`, async function() {
                    let cfg0 = { ...env.cfg }
                    let tr = makeTracer()
                    Object.assign(env.cfg, cfg)
                    let r1 = await settle(call({ timeout, onTrace: tr.onTrace }))
                    assert.strict.equal(r1.e, e)
                    assert.strict.equal(env.launches.length, 1) //最後一次只關閉, 不重啟
                    await env.launches[0].onClose.pm
                    if (timeout !== undefined) {
                        assert.strict.equal((await tr.wait('browser-close')).closed, true) //給了timeout者限時關閉, 處置結果經onTrace通知
                    }
                    Object.assign(env.cfg, cfg0, { fail: undefined }) //只影響其後啟動之瀏覽器, 第一個仍會失敗
                    let r2 = await settle(call({ timeout }))
                    assert.strict.equal(r2.ok, true, r2.e)
                    assert.strict.equal(env.launches.length, 2)
                    assert.strict.deepStrictEqual(env.launches.map((b) => b.isConnected()), [false, true])
                })
            }
        }

        it('最後一次嘗試時不等待關閉完成: 瀏覽器關不掉亦立即以原錯誤結束', async function() {
            Object.assign(env.cfg, { newPage: 'fail', close: 'hang' })
            let r = await settle(call())
            assert.strict.equal(r.e, msgNewPage)
            assert.strict.equal(env.launches[0].calls.close, 1) //已下關閉
            assert.strict.equal(env.launches[0].isConnected(), true) //前提: 尚未關閉完成
        })

        it('兩呼叫同時進行而其一開頁失敗: 另一個照常出圖, 待其結束才關閉; 其間之新呼叫啟動新瀏覽器', async function() {
            let a = await drawing()
            let b0 = env.launches[0]
            b0.cfg.newPage = 'fail'
            let r2 = await settle(call())
            assert.strict.equal(r2.e, msgNewPage)
            await flush()
            assert.strict.equal(b0.calls.close, 0) //使用中, 不中斷
            let r3 = await settle(call())
            assert.strict.equal(r3.ok, true, r3.e) //已作廢, 新呼叫不取用之
            assert.strict.equal(env.launches.length, 2)
            a.gate.resolve()
            let r1 = await a.pm
            assert.strict.equal(r1.ok, true, r1.e)
            await b0.onClose.pm //最後一個使用者結束後關閉
            assert.strict.deepStrictEqual(env.launches.map((b) => b.isConnected()), [false, true])
        })

        it('仍在使用者有兩個時, 須全部結束才關閉', async function() {
            let a = await drawing()
            let b = await drawing()
            let b0 = env.launches[0]
            b0.cfg.newPage = 'fail'
            let r3 = await settle(call())
            assert.strict.equal(r3.e, msgNewPage)
            a.gate.resolve()
            let r1 = await a.pm
            assert.strict.equal(r1.ok, true, r1.e)
            await flush()
            assert.strict.equal(b0.calls.close, 0)
            b.gate.resolve()
            let r2 = await b.pm
            assert.strict.equal(r2.ok, true, r2.e)
            await b0.onClose.pm
            assert.strict.equal(b0.calls.close, 1)
        })

        it('另一呼叫尚在取得瀏覽器(取pid)期間該世代作廢: 照常取得context並出圖', async function() {
            env.cfg.cdp = 'gate'
            let pmA = settle(call({ timeout: 60000 }))
            let b0 = await env.waitLaunch(1, pmA)
            await b0.onCdp.pm //前提: 等待pid中
            b0.cfg.newPage = 'fail'
            let r2 = await settle(call())
            assert.strict.equal(r2.e, msgNewPage)
            b0.cfg.newPage = 'ok'
            b0.gates.cdp.resolve()
            let r1 = await pmA
            assert.strict.equal(r1.ok, true, r1.e)
            assert.strict.equal(env.launches.length, 1)
            await b0.onClose.pm
            assert.strict.equal(b0.isConnected(), false)
        })

        it('兩呼叫皆因開頁失敗: 各以自己之錯誤結束, 瀏覽器只關閉一次', async function() {
            env.cfg.newPage = 'fail'
            let rs = await Promise.all([settle(call()), settle(call())])
            assert.strict.deepStrictEqual(rs.map((r) => r.e), [msgNewPage, msgNewPage])
            await flush()
            assert.strict.deepStrictEqual(env.launches.map((b) => b.calls.close), [1])
        })

        it('WHtml2png.close(): 已作廢而仍有呼叫使用中之瀏覽器一併關閉', async function() {
            let a = await drawing()
            let b0 = env.launches[0]
            b0.cfg.newPage = 'fail'
            await settle(call())
            assert.strict.equal(b0.isConnected(), true) //前提: 已作廢而未關閉
            await WHtml2png.close()
            assert.strict.equal(b0.isConnected(), false)
            a.gate.resolve()
            let r1 = await a.pm
            assert.strict.equal(r1.ok, false) //該呼叫因close()而失敗, 不重試
        })

        it('WHtml2png.close(): 等待最後一次嘗試所下、仍在進行之關閉完成', async function() {
            Object.assign(env.cfg, { newPage: 'fail', close: 'hang' })
            await settle(call())
            let b0 = env.launches[0]
            let done = false
            let pm = WHtml2png.close().then(() => {
                done = true
            })
            await flush()
            assert.strict.equal(done, false)
            b0.gates.close.resolve()
            await pm
            assert.strict.equal(b0.isConnected(), false)
            assert.strict.equal(b0.calls.close, 1) //共用同一次關閉
        })

    })


    describe('常駐瀏覽器斷線: 清除閒置計時器, 行程可自然結束(R12)', function() {

        let hour = 60 * 60 * 1000

        it('閒置中斷線即清除; 其後之呼叫照常啟動並重設', async function() {
            let w = watchTimers((ms) => ms === hour)
            try {
                let r = await settle(call())
                assert.strict.equal(r.ok, true, r.e)
                assert.strict.equal(w.live.size, 1) //前提: 出圖後已排入閒置關閉
                env.launches[0].disconnect()
                assert.strict.equal(w.live.size, 0)
                let r2 = await settle(call())
                assert.strict.equal(r2.ok, true, r2.e)
                assert.strict.equal(env.launches.length, 2)
                assert.strict.equal(w.live.size, 1)
            }
            finally {
                w.restore()
            }
        })

        it('已作廢之舊瀏覽器其後斷線, 不清除現行瀏覽器之閒置計時器', async function() {
            let w = watchTimers((ms) => ms === hour)
            try {
                let a = await drawing()
                let b0 = env.launches[0]
                b0.cfg.newPage = 'fail'
                await settle(call())
                let r = await settle(call())
                assert.strict.equal(r.ok, true, r.e)
                assert.strict.equal(w.live.size, 1) //現行(第二個)瀏覽器之閒置計時器
                b0.disconnect()
                assert.strict.equal(w.live.size, 1)
                a.gate.resolve()
                await a.pm
                assert.strict.equal(w.live.size, 1)
            }
            finally {
                w.restore()
            }
        })

    })


    describe('重試前之等待(假時鐘)', function() {

        //假時鐘只啟用一次, 各案相對推進(理由見unit-timeoutFake)
        before(function() {
            mock.timers.enable({ apis: ['setTimeout'] })
        })

        after(function() {
            mock.timers.reset()
        })

        let tick = async (ms) => {
            mock.timers.tick(ms)
            await flush()
        }

        it('等待中呼叫WHtml2png.close(): 立即結束並清除計時器, 訊息保留原錯誤並註明已中止', async function() {
            env.cfg.screenshot = 'reject'
            let w = watchTimers((ms) => ms === 5000)
            try {
                let trs = [makeTracer(), makeTracer()]
                let pms = trs.map((tr) => settle(call({ retry: 3, onTrace: tr.onTrace })))
                for (let tr of trs) {
                    await tr.wait('retry')
                }
                await flush()
                assert.strict.equal(w.live.size, 2) //前提: 兩呼叫皆在等待
                await WHtml2png.close()
                let rs = await Promise.all(pms) //不推進時鐘即結束
                assert.strict.deepStrictEqual(rs.map((r) => r.e), [0, 1].map(() => `page.screenshot() failed (Error) in fun(page)\n${msgAborted}`))
                assert.strict.equal(w.live.size, 0)
                assert.strict.deepStrictEqual(trs.map((tr) => tr.of('attempt').length), [1, 1]) //不再嘗試
                assert.strict.equal(env.launches.length, 1)
            }
            finally {
                w.restore()
            }
        })

        it('於retry事件之回呼內呼叫close(): 不等待即結束', async function() {
            env.cfg.screenshot = 'reject'
            let w = watchTimers((ms) => ms === 5000)
            try {
                let r = await settle(call({
                    retry: 3,
                    onTrace: (e) => {
                        if (e.type === 'retry') {
                            WHtml2png.close()
                        }
                    },
                }))
                assert.strict.equal(r.e, `page.screenshot() failed (Error) in fun(page)\n${msgAborted}`)
                assert.strict.equal(w.n.set, 0)
            }
            finally {
                w.restore()
            }
        })

        it('逾時之訊息(結尾無換行)後另起一行註明', async function() {
            let hang = () => false
            hang.fake = 'hang'
            let tr = makeTracer()
            let pm = settle(call({ retry: 2, timeout: 1000, funPageWait: hang, onTrace: tr.onTrace }))
            await tr.wait('step', (e) => e.step === 'funPageWait')
            await tick(1000)
            await tr.wait('retry')
            await WHtml2png.close()
            let r = await pm
            assert.strict.equal(r.e, `timeout[1000ms] in funPageWait\n${msgAborted}`)
        })

        it('重試前關閉作廢之瀏覽器期間呼叫close(): 不進入等待, 不再嘗試', async function() {
            Object.assign(env.cfg, { newPage: 'fail', close: 'hang' })
            let tr = makeTracer()
            let pm = settle(call({ retry: 3, onTrace: tr.onTrace }))
            let b0 = await env.waitLaunch(1, pm)
            await b0.onClose.pm //前提: 重試前之關閉進行中
            let pmClose = WHtml2png.close()
            b0.gates.close.resolve()
            await pmClose
            let r = await pm
            assert.strict.equal(r.e, `${msgNewPage}${msgAborted}`)
            assert.strict.equal(tr.of('retry').length, 0)
            assert.strict.equal(env.launches.length, 1)
        })

        it('兩呼叫同時進行而其一開頁失敗(retry:2): 另一個不中斷; 失敗者滿5秒後於新瀏覽器重試成功', async function() {
            let a = await drawing()
            let b0 = env.launches[0]
            b0.cfg.newPage = 'fail'
            let tr = makeTracer()
            let pmB = settle(call({ retry: 2, onTrace: tr.onTrace }))
            await tr.wait('retry')
            assert.strict.equal(b0.calls.close, 0)
            await tick(4999)
            assert.strict.equal(tr.of('attempt').length, 1)
            await tick(1)
            let rB = await pmB
            assert.strict.equal(rB.ok, true, rB.e)
            assert.strict.equal(env.launches.length, 2)
            a.gate.resolve()
            let rA = await a.pm
            assert.strict.equal(rA.ok, true, rA.e)
            await b0.onClose.pm
        })

        it('頁面層錯誤(截圖失敗)之重試沿用同一瀏覽器, 不作廢', async function() {
            env.cfg.screenshot = 'reject'
            let tr = makeTracer()
            let pm = settle(call({ retry: 2, onTrace: tr.onTrace }))
            await tr.wait('retry')
            await flush()
            env.launches[0].cfg.screenshot = 'ok'
            await tick(5000)
            let r = await pm
            assert.strict.equal(r.ok, true, r.e)
            assert.strict.equal(env.launches.length, 1)
            assert.strict.equal(env.launches[0].calls.close, 0)
        })

        it('single模式之等待不受close()影響', async function() {
            env.cfg.screenshot = 'reject'
            let tr = makeTracer()
            let pm = settle(call({ mode: 'single', retry: 2, onTrace: tr.onTrace }))
            await tr.wait('retry')
            env.cfg.screenshot = 'ok'
            await WHtml2png.close()
            await tick(4999)
            assert.strict.equal(tr.of('attempt').length, 1)
            await tick(1)
            let r = await pm
            assert.strict.equal(r.ok, true, r.e)
            assert.strict.equal(tr.of('attempt').length, 2)
        })

    })

})
