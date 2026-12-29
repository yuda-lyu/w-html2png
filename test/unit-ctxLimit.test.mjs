import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import v8 from 'v8'
import vm from 'vm'
import assert from 'assert'
import WHtml2png from '../src/WHtml2png.mjs'
import { installFake, makeTracer } from './tools/fakeChromium.mjs'


//規則R20: alive模式之常駐context(各deviceScaleFactor合計)有上限8, 超過即逐出最久未用者並關閉之; 被逐出者若有進行中之呼叫, 待其結束才關閉(不影響進行中之請求); 每個context同時只供一個呼叫使用見unit-ctxExclusive(規則R25)
//以假playwright瀏覽器記錄各context之deviceScaleFactor與是否已關閉; 同步一律以opt.onTrace事件或假頁面之操作紀錄, 不以延時偵測
let fdTest = path.resolve('./test/_tmp/ctxLimit')
let html = '<div>x</div>'
let exe = process.execPath //executablePath只需為存在之檔案(w-playwright所呼叫之BrowserType已以setBrowserTypeForTest取代, 不會執行)
let CTX_MAX = 8 //README與JSDoc所載之上限
let call = (scale, opt = {}) => WHtml2png(100, 50, scale, html, { mode: 'alive', executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest, ...opt })
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))
let mkFn = (fake) => {
    let f = () => false
    f.fake = fake //假頁面依此決定頁內等待行為: gate待測試放行
    return f
}
//scales, 逐筆相異之deviceScaleFactor(看值即知第幾個)
let scales = [1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.1, 2.2, 2.3]


describe('unit-ctxLimit', function() {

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
        env = installFake()
    })

    afterEach(async function() {
        await env.releaseAll()
        await WHtml2png.close()
        env.restore()
    })

    let ctxOf = (b, scale) => b.contexts.filter((c) => c.opt.deviceScaleFactor === scale)
    let openScales = (b) => b.contexts.filter((c) => !c.closed).map((c) => c.opt.deviceScaleFactor)

    it('逐一使用相異之scale: 常駐context數不超過8, 超過時逐出並關閉最久未用者(最近用過者保留)', async function() {

        //1~8: 未達上限, 皆不逐出
        for (let i = 0; i < CTX_MAX; i++) {
            let r = await settle(call(scales[i]))
            assert.strict.equal(r.ok, true, r.e)
        }
        let b = env.launches[0]
        assert.strict.deepStrictEqual(openScales(b), scales.slice(0, CTX_MAX)) //R20: 未達上限不逐出
        assert.strict.equal(b.calls.contextClose, 0)

        //再用第1個: 成為最近用過者(不新建)
        let tr0 = makeTracer()
        let r0 = await settle(call(scales[0], { onTrace: tr0.onTrace }))
        assert.strict.equal(r0.ok, true, r0.e)
        assert.strict.equal(b.calls.newContext, CTX_MAX) //同scale重用快取
        assert.strict.equal(tr0.of('context-evict').length, 0)

        //第9個: 逐出最久未用者為第2個(第1個剛用過), 且關閉之
        let tr9 = makeTracer()
        let r9 = await settle(call(scales[8], { onTrace: tr9.onTrace }))
        assert.strict.equal(r9.ok, true, r9.e)
        assert.strict.deepStrictEqual(tr9.of('context-evict').map((e) => [e.scale, e.busy]), [[scales[1], false]]) //R20: 逐出最久未用者, 未使用中即關閉
        assert.strict.equal(ctxOf(b, scales[1])[0].closed, true)
        assert.strict.equal(ctxOf(b, scales[0])[0].closed, false) //最近用過者保留
        assert.strict.equal(openScales(b).length, CTX_MAX) //R20: 不超過上限

        //第10、11、12個: 依序逐出第3、4、5個
        for (let i = 9; i < scales.length; i++) {
            let tr = makeTracer()
            let r = await settle(call(scales[i], { onTrace: tr.onTrace }))
            assert.strict.equal(r.ok, true, r.e)
            assert.strict.deepStrictEqual(tr.of('context-evict').map((e) => e.scale), [scales[i - 7]])
            assert.ok(openScales(b).length <= CTX_MAX, `open contexts ${openScales(b).length}`)
        }
        assert.strict.deepStrictEqual(openScales(b).sort(), [scales[0], scales[5], scales[6], scales[7], scales[8], scales[9], scales[10], scales[11]].sort())

        //被逐出之scale再用: 新建context(不取用已關閉者), 並逐出當下最久未用者(第6個)
        let trA = makeTracer()
        let rA = await settle(call(scales[1], { onTrace: trA.onTrace }))
        assert.strict.equal(rA.ok, true, rA.e)
        assert.strict.equal(ctxOf(b, scales[1]).length, 2)
        assert.strict.equal(ctxOf(b, scales[1])[1].closed, false)
        assert.strict.deepStrictEqual(trA.of('context-evict').map((e) => e.scale), [scales[5]])

        //全程同一個常駐瀏覽器(逐出不重啟瀏覽器), 且每個已關閉之context皆無開著之頁面
        assert.strict.equal(env.launches.length, 1)
        for (let c of b.contexts.filter((v) => v.closed)) {
            assert.strict.equal(c.pgs.every((pg) => pg.closed), true)
        }
    })

    it('被逐出之context有進行中之呼叫時不關閉, 待該呼叫結束才關閉, 該呼叫照常出圖', async function() {

        //A: 第1個scale, 卡在頁內等待(funPageWait閘門), 期間其context使用中
        let trA = makeTracer()
        let pmA = settle(call(scales[0], { onTrace: trA.onTrace, funPageWait: mkFn('gate') }))
        await trA.wait('step', (e) => e.step === 'funPageWait')
        let b = env.launches[0]
        let ctxA = ctxOf(b, scales[0])[0]

        //其餘8個scale依序出圖: 第9個(總數超過8)時A之context為最久未用者而被逐出, 但使用中而延後關閉
        let evicts = []
        for (let i = 1; i <= CTX_MAX; i++) {
            let tr = makeTracer()
            let r = await settle(call(scales[i], { onTrace: tr.onTrace }))
            assert.strict.equal(r.ok, true, r.e)
            evicts.push(...tr.of('context-evict').map((e) => [e.scale, e.busy]))
        }
        assert.strict.deepStrictEqual(evicts, [[scales[0], true]]) //R20: 逐出最久未用者, 標明使用中
        assert.strict.equal(ctxA.closed, false) //R20: 使用中者不關閉(不影響進行中之請求)
        assert.strict.equal(openScales(b).length, CTX_MAX + 1) //延後關閉期間暫多1個

        //放行A: 其截圖照常完成, 呼叫結束後其context即關閉
        let pg = b.pages.find((v) => v.ctx === ctxA)
        pg.gateWait.resolve()
        let rA = await pmA
        assert.strict.equal(rA.ok, true, rA.e) //R20: 進行中之請求不受逐出影響
        assert.strict.equal(pg.order.includes('screenshot'), true)
        assert.strict.equal(ctxA.closed, true) //R20: 待其結束才關閉
        assert.strict.equal(openScales(b).length, CTX_MAX)

        //A之scale再用: 新建context
        let r2 = await settle(call(scales[0]))
        assert.strict.equal(r2.ok, true, r2.e)
        assert.strict.equal(ctxOf(b, scales[0]).length, 2)
        assert.strict.equal(env.launches.length, 1)
    })

    it('同一scale之多個呼叫並行而其context皆被逐出時, 各待其呼叫結束才關閉', async function() {

        //A1、A2: 同一scale並行, 皆卡在頁內等待, 各用各的context(R25)
        let tr1 = makeTracer()
        let tr2 = makeTracer()
        let pm1 = settle(call(scales[0], { onTrace: tr1.onTrace, funPageWait: mkFn('gate') }))
        let pm2 = settle(call(scales[0], { onTrace: tr2.onTrace, funPageWait: mkFn('gate') }))
        await tr1.wait('step', (e) => e.step === 'funPageWait')
        await tr2.wait('step', (e) => e.step === 'funPageWait')
        let b = env.launches[0]
        let ctxs = ctxOf(b, scales[0])
        assert.strict.equal(ctxs.length, 2)

        //其餘8個scale依序出圖: 第7、8個時依序逐出上列二者(使用中而延後關閉)
        let evicts = []
        for (let i = 1; i <= CTX_MAX; i++) {
            let tr = makeTracer()
            let r = await settle(call(scales[i], { onTrace: tr.onTrace }))
            assert.strict.equal(r.ok, true, r.e)
            evicts.push(...tr.of('context-evict').map((e) => [i, e.scale, e.busy]))
        }
        assert.strict.deepStrictEqual(evicts, [[7, scales[0], true], [8, scales[0], true]])
        assert.strict.deepStrictEqual(ctxs.map((c) => c.closed), [false, false])

        //放行其一(頁面與呼叫之對應不定, 以先結束者為準): 只關閉其所用者
        ctxs[0].pgs[0].gateWait.resolve()
        let r1 = await Promise.race([pm1, pm2])
        assert.strict.equal(r1.ok, true, r1.e)
        assert.strict.deepStrictEqual(ctxs.map((c) => c.closed), [true, false])

        //放行另一個
        ctxs[1].pgs[0].gateWait.resolve()
        let rs = await Promise.all([pm1, pm2])
        assert.strict.deepStrictEqual(rs.map((r) => r.ok), [true, true], JSON.stringify(rs))
        assert.strict.deepStrictEqual(ctxs.map((c) => c.closed), [true, true])
        assert.strict.equal(openScales(b).length, CTX_MAX)
    })

    it('被逐出之使用中context, 其呼叫以失敗結束(截圖失敗)時亦於結束後關閉', async function() {

        //A: 第1個scale, 卡在頁內等待; 其餘8個scale出圖使A之context被逐出(使用中而延後關閉)
        let trA = makeTracer()
        let pmA = settle(call(scales[0], { onTrace: trA.onTrace, funPageWait: mkFn('gate'), funLog: () => {} }))
        await trA.wait('step', (e) => e.step === 'funPageWait')
        let b = env.launches[0]
        let ctxA = ctxOf(b, scales[0])[0]
        for (let i = 1; i <= CTX_MAX; i++) {
            let r = await settle(call(scales[i]))
            assert.strict.equal(r.ok, true, r.e)
        }
        assert.strict.equal(ctxA.closed, false) //前提: 已被逐出而使用中, 尚未關閉

        //A之截圖失敗: A以錯誤結束, 結束後其context即關閉
        b.cfg.screenshot = 'reject'
        b.pages.find((v) => v.ctx === ctxA).gateWait.resolve()
        let rA = await pmA
        assert.strict.equal(rA.e, 'page.screenshot() failed (Error) in fun(page)\n') //前提: A以失敗結束
        assert.strict.equal(ctxA.closed, true) //R20: 被逐出者於使用之呼叫全部結束(不論成敗)後關閉
        assert.strict.equal(openScales(b).length, CTX_MAX)
    })

    it('被逐出之context關閉失敗時忽略之(不產生未處理之拒絕), 其後之呼叫照常', async function() {
        env.cfg.contextClose = 'reject'
        let got = []
        let onUnhandled = (reason) => {
            got.push(String(reason && reason.message ? reason.message : reason))
        }
        process.on('unhandledRejection', onUnhandled) //mocha不把案內之未處理拒絕判為失敗, 故自行收集
        try {
            for (let i = 0; i <= CTX_MAX; i++) {
                let r = await settle(call(scales[i]))
                assert.strict.equal(r.ok, true, r.e)
            }
            let b = env.launches[0]
            await ctxOf(b, scales[0])[0].onClose.pm //第9個出圖時逐出第1個並關閉之(其close()隨即以錯誤結束)
            await new Promise((resolve) => setImmediate(resolve))
            await new Promise((resolve) => setImmediate(resolve))
            let r2 = await settle(call(scales[1]))
            assert.strict.equal(r2.ok, true, r2.e)
        }
        finally {
            process.off('unhandledRejection', onUnhandled)
        }
        assert.strict.deepStrictEqual([...new Set(got)], []) //R20: 關閉被逐出者之失敗皆忽略
    })

    it('context建立失敗: 該呼叫以建立之錯誤結束, 該瀏覽器作廢, 下一次呼叫於新瀏覽器建立並成功', async function() {
        env.cfg.newContext = 'reject1'
        let logs = []
        let r1 = await settle(call(scales[0], { retry: 1, funLog: (label, safe, detail) => logs.push({ label, safe, detail }) }))
        assert.strict.equal(r1.ok, false)
        assert.strict.equal(r1.e, 'browser.newContext() failed (Error) in strategy.acquire\n', r1.e) //R23: 建立失敗之步驟以固定訊息回報(h2p1105起, 原錯誤不入reject)
        assert.strict.equal(logs.length, 1) //R23: 原錯誤只交診斷出口
        assert.strict.equal(logs[0].label, 'w-html2png: browser.newContext() failed')
        assert.strict.equal(String(logs[0].detail && logs[0].detail.message).includes('fake newContext failed'), true) //回報建立失敗之原因(經診斷出口)
        env.cfg.newContext = 'ok' //其後新啟動之瀏覽器正常建立(各瀏覽器於建立時複製cfg)
        let r2 = await settle(call(scales[0]))
        assert.strict.equal(r2.ok, true, r2.e)
        assert.strict.equal(env.launches.length, 2) //R12: 瀏覽器層錯誤, 不論是否再重試皆作廢, 其後之呼叫不取用之
        assert.strict.deepStrictEqual(env.launches.map((b) => b.calls.newContext), [1, 1])
        assert.strict.equal(env.launches[0].isConnected(), false)
    })

    it('context建立失敗時, 快取不留失敗之項: 尚在取得同一瀏覽器之另一呼叫重新建立並成功', async function() {
        //spec: 規則R20第3點、R12: 作廢不中斷使用中之其他呼叫
        env.cfg.newContext = 'reject1'
        env.cfg.cdp = 'gate'
        let pmA = settle(call(scales[0], { retry: 1, timeout: 60000 }))
        let b = await env.waitLaunch(1, pmA)
        await b.onCdp.pm //前提: A等待pid中, 尚未建立context
        let rB = await settle(call(scales[0], { retry: 1 }))
        assert.strict.equal(rB.e, 'browser.newContext() failed (Error) in strategy.acquire\n')
        b.gates.cdp.resolve()
        let rA = await pmA
        assert.strict.equal(rA.ok, true, rA.e)
        assert.strict.equal(env.launches.length, 1)
        assert.strict.equal(b.calls.newContext, 2)
    })

    it('context建立失敗者不占名額: 尚在取得同一瀏覽器之另8個呼叫(恰為上限)各建一個, 皆不逐出', async function() {
        env.cfg.newContext = 'reject1'
        env.cfg.cdp = 'gate'
        let tr = makeTracer()
        let pms = scales.slice(0, CTX_MAX).map((s) => settle(call(s, { timeout: 60000, onTrace: tr.onTrace })))
        let b = await env.waitLaunch(1, pms[0])
        await b.onCdp.pm //前提: 8個呼叫皆等待pid中, 尚未建立context
        let rB = await settle(call(scales[CTX_MAX]))
        assert.strict.equal(rB.e, 'browser.newContext() failed (Error) in strategy.acquire\n')
        b.gates.cdp.resolve()
        for (let r of await Promise.all(pms)) {
            assert.strict.equal(r.ok, true, r.e)
        }
        assert.strict.equal(b.calls.newContext, CTX_MAX + 1) //前提: 失敗者1個, 其後8個皆建於同一瀏覽器
        assert.strict.deepStrictEqual(tr.of('context-evict'), []) //R20第3點: 失敗之項已移除, 未超過上限
    })

    //spec: R12第3點: 已作廢者只登記至關閉完成為止, 其後不再保留該瀏覽器(長駐行程不因反覆之瀏覽器層錯誤而累積)
    it('作廢之瀏覽器關閉完成後不再被保留', async function() {
        v8.setFlagsFromString('--expose-gc')
        let gc = vm.runInNewContext('gc')
        let refs = []
        let failOnce = async () => { //獨立函數, 使其區域變數於返回後不再持有瀏覽器
            env.cfg.newPage = 'fail'
            env.cfg.pid = null //不起空轉子行程(其exit監聽會持有假瀏覽器至收尾)
            let r = await settle(call(1))
            assert.strict.equal(r.ok, false)
            let b = env.launches[0]
            await b.onClose.pm
            refs.push(new WeakRef(b))
            env.launches.length = 0 //替身自己之登記
        }
        await failOnce()
        for (let i = 0; i < 20 && refs[0].deref() !== undefined; i++) {
            await new Promise((resolve) => setImmediate(resolve)) //WeakRef取用過者於本輪事件結束前不回收
            gc()
        }
        assert.strict.equal(refs[0].deref(), undefined)
    })

    it('context建立失敗且retry>1: 屬瀏覽器層錯誤, 重試前關閉本世代, 重試於新世代成功', async function() {
        //spec: 規則R20/R12: 瀏覽器已啟動但無法建立context屬瀏覽器層錯誤, 附上世代供重試前關閉本世代(h2p1105 mutcheck F1行M010/M011補案)
        this.timeout(60000) //重試前等待5秒
        env.cfg.newContext = 'reject1' //第一個瀏覽器之第一次建立失敗
        let pm = settle(call(scales[0], { retry: 2 }))
        await env.waitLaunch(1, pm)
        env.cfg.newContext = 'ok' //其後新啟動之瀏覽器正常建立(各瀏覽器於建立時複製cfg)
        let r = await pm
        assert.strict.equal(r.ok, true, r.e) //重試成功
        assert.strict.equal(env.launches.length, 2) //重試於新世代(新啟動之瀏覽器)
        assert.strict.equal(env.launches[0].isConnected(), false) //建立失敗之世代已於重試前關閉
        assert.strict.equal(env.launches[0].calls.newContext, 1) //失敗之世代不再被用來建立context
    })

    it('等待context建立期間常駐瀏覽器被關閉(WHtml2png.close()): 不回傳已關閉世代之context, 以固定訊息結束而不開頁', async function() {
        //spec: 規則R20第3點(h2p1105): getContext於context建立完成後再比對世代, 已被關閉者不回傳其context
        env.cfg.newContext = 'gate'
        let pm = settle(call(scales[0]))
        let b = await env.waitLaunch(1, pm)
        await b.onNewContext.pm //前提: 已開始建立context(等待中)
        await WHtml2png.close()
        assert.strict.equal(b.isConnected(), false) //前提: 該世代已關閉
        b.gates.newContext.resolve() //建立完成(屬已關閉之世代)
        let r = await pm
        assert.strict.equal(r.e, 'resident browser has been closed in strategy.acquire\n') //R20第3點、R23: 固定訊息
        assert.strict.equal(b.calls.newPage, 0) //不以已關閉世代之context開頁
    })

    it('等待context建立期間常駐瀏覽器被關閉, 而建立本身因關閉而失敗(真playwright之行為): 同樣以固定訊息結束, 不交診斷出口、不開頁', async function() {
        //spec: 規則R20第3點(h2p1105外審F1): 真playwright於瀏覽器關閉時拒絕進行中之newContext(TargetClosedError); 關閉所致之建立失敗與建立完成後之比對同為常駐瀏覽器已關閉, 不是瀏覽器層錯誤
        env.cfg.newContext = 'hang' //建立卡住, 瀏覽器斷線時以錯誤結束(同playwright)
        let logs = []
        let pm = settle(call(scales[0], { funLog: (label, safe, detail) => logs.push({ label, safe, detail }) }))
        let b = await env.waitLaunch(1, pm)
        await b.onNewContext.pm //前提: 已開始建立context(等待中)
        await WHtml2png.close()
        assert.strict.equal(b.isConnected(), false) //前提: 該世代已關閉
        let r = await pm
        assert.strict.equal(r.e, 'resident browser has been closed in strategy.acquire\n') //R20第3點、R23: 固定訊息
        assert.strict.equal(logs.length, 0) //關閉所致, 非步驟失敗, 不交診斷出口
        assert.strict.equal(b.calls.newPage, 0) //不開頁
    })

    it('啟動期間WHtml2png.close(): 啟動完成後不建立context, 以固定訊息結束', async function() {
        //spec: 規則R20第3點: getContext於取得瀏覽器後比對世代(h2p1105 mutcheck M028補案)
        env.cfg.launch = 'hang'
        let pm = settle(call(scales[0]))
        let b = await env.waitLaunch(1, pm)
        let pmClose = WHtml2png.close()
        env.launchGate.resolve() //啟動完成(屬已關閉之世代)
        await pmClose
        let r = await pm
        assert.strict.equal(r.e, 'resident browser has been closed in strategy.acquire\n') //R20第3點、R23: 固定訊息
        assert.strict.equal(b.calls.newContext, 0) //不於已關閉之世代建立context
        assert.strict.equal(b.isConnected(), false) //該世代已關閉
    })

    it('給了opt.timeout之呼叫於取pid期間WHtml2png.close(): 取得pid後不建立context, 以固定訊息結束', async function() {
        //spec: 規則R20第3點: getContext於取得pid後比對世代(h2p1105 mutcheck M029補案)
        env.cfg.cdp = 'gate'
        let pm = settle(call(scales[0], { timeout: 60000 }))
        let b = await env.waitLaunch(1, pm)
        await b.onCdp.pm //前提: 已開始取pid(等待中)
        await WHtml2png.close()
        assert.strict.equal(b.isConnected(), false) //前提: 該世代已關閉
        b.gates.cdp.resolve() //取得pid(屬已關閉之世代)
        let r = await pm
        assert.strict.equal(r.e, 'resident browser has been closed in strategy.acquire\n') //R20第3點、R23: 固定訊息
        assert.strict.equal(b.calls.newContext, 0) //不於已關閉之世代建立context
    })

    it('同一scale連續重用: 皆取用同一context(不新建)', async function() {
        for (let i = 0; i < 3; i++) {
            let r = await settle(call(scales[0]))
            assert.strict.equal(r.ok, true, r.e)
        }
        let b = env.launches[0]
        assert.strict.equal(b.calls.newContext, 1) //R20: 同scale取用快取(取用即移至最近使用, 鍵不變)
        assert.strict.equal(ctxOf(b, scales[0]).length, 1)
    })

    it('single模式不受影響: 每次呼叫自建瀏覽器與context, 出圖後即關閉瀏覽器', async function() {
        for (let i = 0; i < 3; i++) {
            let r = await settle(call(scales[i], { mode: 'single' }))
            assert.strict.equal(r.ok, true, r.e)
        }
        assert.strict.equal(env.launches.length, 3)
        assert.strict.deepStrictEqual(env.launches.map((v) => [v.contexts.length, v.contexts[0].opt.deviceScaleFactor, v.isConnected()]), [[1, scales[0], false], [1, scales[1], false], [1, scales[2], false]])
    })

})
