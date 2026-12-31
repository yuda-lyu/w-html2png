import { EventEmitter } from 'events'
import { spawn } from 'child_process'
import wpw from 'w-playwright'


//測試用假playwright瀏覽器: 經w-playwright之測試接縫setBrowserTypeForTest取代其所呼叫之BrowserType(本套件之src與測試取同一個w-playwright, 同時生效), 使「瀏覽器卡死」可由測試以閘門(gate)精確控制, 不暫停真chrome行程
//替身收到之選項為w-playwright合併後者(含守門之--disable-features), 不呼叫next(), 故不啟動任何真瀏覽器
//主程序pid預設指向測試自行啟動之一個真實空轉行程(node), 使強制結束(樹狀結束pid)可被真實驗證: 行程是否結束以其exit事件為準
//只實作WHtml2png.mjs用到之介面子集: launch -> browser(on/off/isConnected/close/newContext/newBrowserCDPSession) -> context(route/newPage/pages/browser/close) -> page(on/setDefaultNavigationTimeout/setViewportSize/setContent/goto/waitForLoadState/evaluate/waitForFunction/screenshot/close); waitForFunction回傳handle(evaluate)


//makeGate, 建立閘門: pm為卡住之Promise, 由測試呼叫resolve/reject放行
function makeGate() {
    let gate = {}
    gate.pm = new Promise((resolve, reject) => {
        gate.resolve = resolve
        gate.reject = reject
    })
    return gate
}


//spawnIdle, 啟動空轉子行程(代表瀏覽器主程序), 結束時回傳之exited為Promise(以exit事件解決)
function spawnIdle() {
    let child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1e6)'], { windowsHide: true, stdio: 'ignore' })
    child.exited = new Promise((resolve) => {
        child.once('exit', () => {
            resolve(true)
        })
    })
    return child
}


//installFake, 以setBrowserTypeForTest安裝假BrowserType之launch, 回傳env(env.restore還原); env.cfg為預設行為, 各瀏覽器建立時複製一份(browser.cfg), 可於執行中改動
//cfg.launch:'ok'|'hang'(hang時launch卡住直到env.launchGate.resolve())|'throw'(launch以錯誤結束, w-playwright依真啟動之規則轉為E_LAUNCH)
//cfg.prelaunch:'ok'|'gate'(待env.prelaunchGate.resolve()才建立假瀏覽器並計入launches, 代表仍在w-playwright之啟動前置(環境與版本檢查、登入守門讀錯誤次數); w-playwright 1.0.20起換上替身者不執行守門, 故此段時間由替身控制; releaseAll不放行之)
//cfg.cdp:'ok'|'hang'|'gate'(待browser.gates.cdp放行才返回; browser.onCdp於被呼叫時解決)|'fail1'(第一次以錯誤結束); cfg.pid:'child'(預設, 真實空轉行程)|數字|null(CDP不回browser行程)
//cfg.pageWaitValue:(選用)函數(第幾次, 自1起)=>值, 為waitForFunction所得handle之值(預設true): 真playwright對回傳Promise之函數只等其落定, handle之值為解析後之值, 可為假; 值為FAKE_DESTROYED者handle.evaluate以錯誤結束(執行環境因導覽而銷毀), 為Promise者待其落定
//cfg.popup:(選用)true者每次開頁另於同一context多出一個分頁(代表網頁自行開啟之視窗), 不隨該頁關閉
//cfg.close:'ok'|'hang'|'reject'|'slow'(立即斷線, close()待gates.close放行才返回); cfg.newPage:'ok'|'hang'; cfg.pageClose:'ok'|'hang'; cfg.pageWait:'ok'|'hang'(hang時頁內等待卡住, 頁面關閉即以錯誤結束)
//cfg.nav:'ok'|'gate'(setContent/goto待page.gateNav放行才返回, 代表networkidle尚未到達)
//cfg.load:'ok'(立即發出load)|'silent'(回報已load但不發出事件, 事件由測試於載入期間自行發出)|'gate'(待page.gateLoad放行才發出load)|'reject'(限時內未load)|'gate-reject'(待page.gateLoad放行後才以錯誤結束); 頁面關閉時等待中者以錯誤結束
//cfg.settle(頁內計時器, 即page.evaluate):'ok'(立即返回)|'gate'(每次待page.gateEval放行, 放行後換新閘門)|'hang'(不返回, 頁面關閉時以錯誤結束)|'reject'(每次以錯誤結束)|'reject1'(第一次以錯誤結束, 代表導覽使執行環境銷毀)
//cfg.screenshot:'ok'|'reject'(以FAKE_SCREENSHOT_ERROR之訊息結束, 代表Playwright之原錯誤含路徑等外來值)|函數(每次截圖以其回傳值為結果: 函數內拋出任意值即以該值結束, 回傳Promise即待其落定, 供共用語料之任意值與測試閘門經真實呼叫點); 頁面記錄截圖之選項(screenshotOpts)
//cfg.newContext:'ok'|'hang'|'reject1'(該瀏覽器之第一次newContext以錯誤結束, 其後正常)|'gate'(待browser.gates.newContext放行才建立; browser.onNewContext於被呼叫時解決); cfg.contextClose:'ok'|'reject'(context已關閉後close()仍以錯誤結束, 代表playwright關閉context時拋錯)
//cfg.fail:{ <操作>: true|函數 }, 使該操作以錯誤結束(注入失敗, 規則R23之站點): true為FAKE_STEP_ERROR(操作)之Error(含記號、路徑與網址帳密, 代表Playwright原錯誤之外來值), 函數為以其回傳值結束; 操作為launch(啟動以含記號之錯誤結束, w-playwright轉為E_LAUNCH)、newContext、route、newPage、setViewportSize、setContent、goto、waitForFunction、screenshot、pageClose(頁面仍關閉後才以錯誤結束)、close(瀏覽器close()以錯誤結束而仍連線)、on(page.on同步拋錯)
//context記錄建立時之選項(opt, 含deviceScaleFactor)與是否已關閉(closed、onClose), 已關閉之context開頁即以錯誤結束(同playwright); 頁面記錄setViewportSize之引數(viewport)
function installFake(cfg = {}) {
    let restoreSeam = null
    let launchWaiters = []
    let env = {
        cfg: { prelaunch: 'ok', launch: 'ok', cdp: 'ok', pid: 'child', close: 'ok', newPage: 'ok', pageClose: 'ok', pageWait: 'ok', load: 'ok', settle: 'ok', screenshot: 'ok', ...cfg },
        launches: [],
        launchOpts: [], //替身收到之(合併後)選項, 含launch:'throw'而未建立瀏覽器者
        children: [],
        launchGate: makeGate(),
        prelaunchGate: makeGate(),
        restore: () => {
            restoreSeam()
        },
        //waitLaunch, 等到第n個假瀏覽器已建立(替身之launch已被呼叫)才解決: w-playwright於呼叫替身前另有非同步之前置(環境與版本檢查), 替身不再於WHtml2png發起啟動之同一tick被呼叫, 依賴「啟動已發起」之時點者以此事件同步(不以延時偵測)
        //pm(選用)為該次出圖之Promise: 其先於替身被呼叫而結束時(如登入守門拒絕), 以含其結果之錯誤reject, 不懸置至測試逾時
        waitLaunch: (n, pm = null) => {
            let pmLaunch = null
            if (env.launches.length >= n) {
                pmLaunch = Promise.resolve(env.launches[n - 1])
            }
            else {
                pmLaunch = new Promise((resolve) => {
                    launchWaiters.push({ n, resolve })
                })
            }
            if (pm === null) {
                return pmLaunch
            }
            let pmEnd = Promise.resolve(pm).then((r) => {
                throw new Error(`the call settled before launch ${n}: ${JSON.stringify(r)}`)
            }, (err) => {
                throw new Error(`the call failed before launch ${n}: ${String(err)}`)
            })
            return Promise.race([pmLaunch, pmEnd])
        },
        //releaseAll, 放行所有卡住者並結束殘留之空轉行程(測試收尾用)
        releaseAll: async () => {
            env.launchGate.resolve()
            for (let b of env.launches) {
                b.releaseAll()
            }
            for (let child of env.children) {
                if (child.exitCode === null && child.signalCode === null) {
                    child.kill()
                }
            }
            await Promise.all(env.children.map((child) => child.exited))
        },
    }

    let launch = (opt) => {
        env.launchOpts.push(opt)
        if (env.cfg.launch === 'throw') {
            return Promise.reject(new Error('fake launch failure'))
        }
        if (env.cfg.fail && env.cfg.fail.launch) {
            return Promise.reject(new Error(FAKE_STEP_ERROR('launch')))
        }
        let browser = new FakeBrowser(env, { ...env.cfg }, opt)
        env.launches.push(browser)
        launchWaiters = launchWaiters.filter((w) => {
            if (env.launches.length >= w.n) {
                w.resolve(env.launches[w.n - 1])
                return false
            }
            return true
        })
        if (browser.cfg.launch === 'hang') {
            return env.launchGate.pm.then(() => browser)
        }
        return Promise.resolve(browser)
    }
    restoreSeam = wpw.setBrowserTypeForTest({
        launch: (opt) => {
            if (env.cfg.prelaunch === 'gate') {
                return env.prelaunchGate.pm.then(() => launch(opt))
            }
            return launch(opt)
        },
    })

    return env
}


class FakeBrowser extends EventEmitter {

    constructor(env, cfg, launchOpt) {
        super()
        this.env = env
        this.cfg = cfg
        this.launchOpt = launchOpt
        this.connected = true
        this.pendings = [] //卡住中之操作, 瀏覽器斷線時以錯誤結束(同playwright)
        this.gates = { close: makeGate(), newPage: makeGate(), cdp: makeGate(), newContext: makeGate() }
        this.onClose = makeGate()
        this.onNewContext = makeGate()
        this.onCdp = makeGate()
        this.calls = { close: 0, cdp: 0, newContext: 0, contextClose: 0, newPage: 0, pageClose: 0, setContent: 0, goto: 0, screenshot: 0 }
        this.contexts = []
        this.pages = []
        this.child = null
        this.pid = cfg.pid
        if (cfg.pid === 'child') {
            this.child = spawnIdle()
            env.children.push(this.child)
            this.pid = this.child.pid
            this.child.once('exit', () => {
                this.disconnect()
            })
        }
    }

    isConnected() {
        return this.connected
    }

    //failOf, cfg.fail[op]有值時回傳該次操作之錯誤值, 否則null
    failOf(op) {
        let f = this.cfg.fail && this.cfg.fail[op]
        if (!f) {
            return null
        }
        return typeof f === 'function' ? f(op) : new Error(FAKE_STEP_ERROR(op))
    }

    //disconnect, 瀏覽器斷線: 發出disconnected並使卡住中之操作以錯誤結束
    disconnect() {
        if (!this.connected) {
            return
        }
        this.connected = false
        for (let p of this.pendings) {
            p.reject(new Error('Target page, context or browser has been closed'))
        }
        this.pendings = []
        this.emit('disconnected')
    }

    //hang, 建立卡住之Promise, 瀏覽器斷線時以錯誤結束
    hang() {
        let gate = makeGate()
        this.pendings.push(gate)
        return gate.pm
    }

    releaseAll() {
        this.gates.close.resolve()
        this.gates.newPage.resolve()
        this.gates.cdp.resolve()
        this.gates.newContext.resolve()
        for (let p of this.pendings) {
            p.reject(new Error('released by test'))
        }
        this.pendings = []
        for (let pg of this.pages) {
            pg.releaseAll()
        }
    }

    close() {
        this.calls.close++
        this.onClose.resolve() //供測試以事件等待「已被要求關閉」
        let ef = this.failOf('close')
        if (ef !== null) {
            return Promise.reject(ef) //拋錯但行程仍在(仍連線)
        }
        if (this.cfg.close === 'hang') {
            return this.gates.close.pm.then(() => {
                this.disconnect()
            })
        }
        if (this.cfg.close === 'reject') {
            return Promise.reject(new Error('close failed')) //拋錯但行程仍在(仍連線)
        }
        if (this.cfg.close === 'slow') {
            this.disconnect() //連線已斷(發出disconnected), 但close()待gates.close放行才返回: 代表真playwright於斷線後仍等行程結束與刪除暫存設定檔, 負載高時可逾10秒
            return this.gates.close.pm
        }
        this.disconnect()
        return Promise.resolve()
    }

    async newContext(opt) {
        this.calls.newContext++
        this.onNewContext.resolve()
        if (this.cfg.newContext === 'hang') {
            return this.hang()
        }
        if (this.cfg.newContext === 'gate') {
            await this.gates.newContext.pm //待測試放行(browser.gates.newContext.resolve()), 不隨斷線結束
        }
        let ef = this.failOf('newContext')
        if (ef !== null) {
            throw ef
        }
        if (this.cfg.newContext === 'reject1' && !this.newContextFailed) {
            this.newContextFailed = true
            throw new Error('fake newContext failed')
        }
        let ctx = new FakeContext(this, opt)
        this.contexts.push(ctx)
        return ctx
    }

    async newBrowserCDPSession() {
        this.calls.cdp++
        this.onCdp.resolve() //供測試以事件等待「已開始取pid」
        if (this.cfg.cdp === 'hang') {
            return this.hang()
        }
        if (this.cfg.cdp === 'gate') {
            await this.gates.cdp.pm //待測試放行(browser.gates.cdp.resolve())
        }
        if (this.cfg.cdp === 'fail1' && this.calls.cdp === 1) {
            throw new Error('cdp failed once') //第一次失敗, 之後正常
        }
        let processInfo = [{ type: 'renderer', id: 1 }]
        if (this.pid !== null && this.pid !== undefined) {
            processInfo.unshift({ type: 'browser', id: this.pid })
        }
        return {
            send: async () => {
                return { processInfo }
            },
            detach: async () => {},
        }
    }

}


class FakeContext {

    constructor(browser, opt) {
        this.b = browser
        this.opt = opt || {}
        this.closed = false
        this.onClose = makeGate() //供測試以事件等待「已被關閉」
        this.pgs = [] //曾開之全部頁面(含已關閉者)
        this.routes = [] //已攔截之網址
    }

    //pages, 同playwright: 尚開著之頁面
    pages() {
        return this.pgs.filter((pg) => !pg.closed)
    }

    async route(url) {
        let ef = this.b.failOf('route')
        if (ef !== null) {
            throw ef
        }
        this.routes.push(url)
    }

    browser() {
        return this.b
    }

    //close, 關閉context: 同playwright, 其內之頁面一併關閉(等待中之頁面操作以錯誤結束); closed於呼叫當下即設定
    async close() {
        if (this.closed) {
            return
        }
        this.closed = true
        this.b.calls.contextClose++
        for (let pg of this.pgs) {
            pg.closeByContext()
        }
        this.onClose.resolve()
        if (this.b.cfg.contextClose === 'reject') {
            throw new Error('fake context close failed')
        }
    }

    newPage() {
        this.b.calls.newPage++
        if (this.closed) {
            return Promise.reject(new Error('Target page, context or browser has been closed'))
        }
        if (this.b.cfg.newPage === 'hang') {
            return this.b.gates.newPage.pm.then(() => this.mk())
        }
        if (this.b.cfg.newPage === 'fail') {
            return Promise.reject(new Error('newPage failed'))
        }
        let ef = this.b.failOf('newPage')
        if (ef !== null) {
            return Promise.reject(ef)
        }
        return Promise.resolve(this.mk())
    }

    mk() {
        let pg = new FakePage(this.b, this)
        this.b.pages.push(pg)
        this.pgs.push(pg)
        if (this.b.cfg.popup) {
            this.pgs.push(new FakePage(this.b, this))
        }
        return pg
    }

}


//FAKE_SCREENSHOT_ERROR, cfg.screenshot為'reject'時截圖錯誤之訊息: 代表Playwright原錯誤所帶之外來值(呼叫紀錄、設定檔路徑、網址帳密), 含可辨識之記號供斷言其不外洩
let FAKE_SCREENSHOT_ERROR = 'page.screenshot: Protocol error (Page.captureScreenshot): FAKE-SECRET-1079 at /home/fake-user/.config/fake-profile http://fu:fake-pw-1079@127.0.0.1:9/x'

//FAKE_STEP_ERROR, cfg.fail注入失敗之訊息(依操作名): 同上, 代表Playwright各步驟原錯誤所帶之外來值
let FAKE_STEP_ERROR = (op) => `${op}: Protocol error (Target.fake): FAKE-SECRET-1105 at /home/fake-user/.config/fake-profile http://fu:fake-pw-1105@127.0.0.1:9/x`


//FAKE_DESTROYED, cfg.pageWaitValue回傳此值者, 代表取得handle後頁面已導覽(執行環境銷毀)
let FAKE_DESTROYED = {}


class FakePage {

    constructor(browser, ctx = null) {
        this.b = browser
        this.ctx = ctx
        this.viewport = null
        this.closed = false
        this.pendings = []
        this.gateWait = makeGate()
        this.gateNav = makeGate()
        this.gateLoad = makeGate()
        this.gateEval = makeGate()
        this.listeners = {}
        this.order = [] //頁面操作之依序紀錄, 供斷言事件順序
        this.evals = [] //page.evaluate之引數(頁內計時器之毫秒數)
        this.waitArgs = [] //page.waitForFunction之引數{ fn, arg, opt }
        this.waiters = []
        this.nEvalReject = 0
    }

    setDefaultNavigationTimeout() {}

    on(ev, fn) {
        let ef = this.b.failOf('on')
        if (ef !== null) {
            throw ef
        }
        this.listeners[ev] = this.listeners[ev] || []
        this.listeners[ev].push(fn)
    }

    //emit, 由測試發出頁面事件(pageerror、load、request、requestfinished、requestfailed、close)
    emit(ev, arg) {
        for (let fn of this.listeners[ev] || []) {
            fn(arg)
        }
    }

    //record, 記錄頁面操作並放行等待該操作之測試
    record(name) {
        this.order.push(name)
        for (let w of this.waiters.slice()) {
            if (this.order.filter((v) => v === w.name).length >= w.n) {
                this.waiters.splice(this.waiters.indexOf(w), 1)
                w.resolve()
            }
        }
    }

    //waitOrder, 等第n次該頁面操作(含已發生者), 以事件同步, 不以延時偵測
    waitOrder(name, n = 1) {
        if (this.order.filter((v) => v === name).length >= n) {
            return Promise.resolve()
        }
        return new Promise((resolve) => {
            this.waiters.push({ name, n, resolve })
        })
    }

    async setViewportSize(sz) {
        this.viewport = sz
        let ef = this.b.failOf('setViewportSize')
        if (ef !== null) {
            throw ef
        }
    }

    async setContent(h) {
        this.html = h //供測試斷言注入之頁面內容
        this.b.calls.setContent++
        this.record('setContent')
        if (this.b.cfg.nav === 'gate') {
            await this.gateNav.pm
        }
        let ef = this.b.failOf('setContent')
        if (ef !== null) {
            throw ef
        }
    }

    async goto() {
        this.b.calls.goto++
        this.record('goto')
        if (this.b.cfg.nav === 'gate') {
            await this.gateNav.pm
        }
        let ef = this.b.failOf('goto')
        if (ef !== null) {
            throw ef
        }
    }

    //waitForLoadState, 行為由cfg.load決定; 引數記於loadOpts
    waitForLoadState(state, opt) {
        this.record('waitForLoadState')
        this.loadOpts = { state, ...opt }
        if (this.closed) {
            return Promise.reject(new Error('Target page, context or browser has been closed'))
        }
        let mode = this.b.cfg.load
        let fired = () => {
            this.emit('load')
        }
        if (mode === 'silent') {
            return Promise.resolve() //load事件已由測試發出(於載入完成前), 只回報已到達
        }
        if (mode === 'reject') {
            return Promise.reject(new Error('Timeout 60000ms exceeded.'))
        }
        if (mode === 'gate' || mode === 'gate-reject') {
            return this.pending(this.gateLoad.pm.then(() => {
                if (mode === 'gate-reject') {
                    throw new Error('Timeout 60000ms exceeded.')
                }
                fired()
            }))
        }
        fired()
        return Promise.resolve()
    }

    //evaluate, 代表頁內計時器, 行為由cfg.settle決定; 引數(毫秒數)記於evals
    evaluate(fn, arg) {
        this.record('evaluate')
        this.evals.push(arg)
        this.evalFn = fn
        if (this.closed) {
            return Promise.reject(new Error('Target page, context or browser has been closed'))
        }
        let mode = this.b.cfg.settle
        if (mode === 'reject' || (mode === 'reject1' && this.nEvalReject === 0)) {
            this.nEvalReject++
            return Promise.reject(new Error('Execution context was destroyed, most likely because of a navigation'))
        }
        if (mode === 'hang') {
            return this.pending(new Promise(() => {}))
        }
        if (mode === 'gate') {
            let g = this.gateEval
            return this.pending(g.pm.then(() => {
                if (this.gateEval === g) {
                    this.gateEval = makeGate()
                }
            }))
        }
        return Promise.resolve()
    }

    //pending, 等待中之頁面操作: 頁面或瀏覽器關閉時以錯誤結束(同playwright)
    pending(pm) {
        let gate = makeGate()
        this.pendings.push(gate)
        this.b.pendings.push(gate)
        pm.then(gate.resolve, gate.reject)
        return gate.pm
    }

    //waitForFunction, 行為由funPageWait函數之fake屬性(優先)或cfg.pageWait決定: hang卡住(頁面或瀏覽器關閉即以錯誤結束), gate等測試放行(page.gateWait.resolve()), 其餘立即完成; 引數記於waitArgs
    waitForFunction(fn, arg, opt) {
        this.record('waitForFunction')
        this.waitArgs.push({ fn, arg, opt })
        if (this.closed) {
            return Promise.reject(new Error('Target page, context or browser has been closed'))
        }
        let n = this.waitArgs.length
        let handle = {
            evaluate: async (f) => {
                let v = this.b.cfg.pageWaitValue ? await this.b.cfg.pageWaitValue(n) : true
                if (v === FAKE_DESTROYED) {
                    throw new Error('Execution context was destroyed, most likely because of a navigation')
                }
                return f(v)
            },
        }
        let mode = (fn && fn.fake) || this.b.cfg.pageWait
        if (mode === 'reject') {
            return Promise.reject(new Error('waitForFunction failed'))
        }
        let ef = this.b.failOf('waitForFunction')
        if (ef !== null) {
            return Promise.reject(ef)
        }
        if (mode === 'hang') {
            let gate = makeGate()
            this.pendings.push(gate)
            this.b.pendings.push(gate)
            return gate.pm
        }
        if (mode === 'gate') {
            return this.gateWait.pm.then(() => handle)
        }
        return Promise.resolve(handle)
    }

    async screenshot(opt) {
        this.b.calls.screenshot++
        this.record('screenshot')
        this.screenshotOpts = opt
        if (typeof this.b.cfg.screenshot === 'function') {
            return this.b.cfg.screenshot(this)
        }
        if (this.b.cfg.screenshot === 'reject') {
            throw new Error(FAKE_SCREENSHOT_ERROR)
        }
        let ef = this.b.failOf('screenshot')
        if (ef !== null) {
            throw ef
        }
        return Buffer.from('fake-png')
    }

    //closeByContext, 所屬context關閉時之頁面關閉(不計入pageClose, 不受cfg.pageClose影響)
    closeByContext() {
        if (this.closed) {
            return
        }
        this.closed = true
        this.emit('close')
        for (let p of this.pendings) {
            p.reject(new Error('Target page, context or browser has been closed'))
        }
        this.pendings = []
    }

    close() {
        this.b.calls.pageClose++
        if (this.b.cfg.pageClose === 'hang') {
            return this.b.hang()
        }
        this.closed = true
        this.emit('close')
        for (let p of this.pendings) {
            p.reject(new Error('Target page, context or browser has been closed'))
        }
        this.pendings = []
        let ef = this.b.failOf('pageClose')
        if (ef !== null) {
            return Promise.reject(ef)
        }
        return Promise.resolve()
    }

    releaseAll() {
        this.gateWait.resolve()
        this.gateNav.resolve()
        this.gateLoad.resolve()
        this.gateEval.resolve()
        for (let p of this.pendings) {
            p.reject(new Error('released by test'))
        }
        this.pendings = []
    }

}


//makeTracer, 收集onTrace事件並提供以事件同步之等待(不以延時偵測): wait(type, pred)回傳第一個符合之事件(含已發生者), waitCount(type, n)等第n個該型事件
function makeTracer() {
    let events = []
    let waiters = []
    let onTrace = (e) => {
        events.push(e)
        for (let w of waiters.slice()) {
            if (w.test(e)) {
                waiters.splice(waiters.indexOf(w), 1)
                w.resolve(e)
            }
        }
    }
    let wait = (type, pred = () => true) => {
        let test = (e) => e.type === type && pred(e)
        let hit = events.find(test)
        if (hit) {
            return Promise.resolve(hit)
        }
        return new Promise((resolve) => {
            waiters.push({ test, resolve })
        })
    }
    let waitCount = (type, n) => {
        let hits = events.filter((e) => e.type === type)
        if (hits.length >= n) {
            return Promise.resolve(hits[n - 1])
        }
        return new Promise((resolve) => {
            let c = hits.length
            waiters.push({
                test: (e) => e.type === type && ++c >= n,
                resolve,
            })
        })
    }
    let of = (type) => events.filter((e) => e.type === type)
    return { events, onTrace, wait, waitCount, of }
}


export { installFake, makeGate, makeTracer, FAKE_SCREENSHOT_ERROR, FAKE_STEP_ERROR, FAKE_DESTROYED }
