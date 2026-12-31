import fs from 'fs'
import path from 'path'
import wpw from 'w-playwright'
import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import size from 'lodash-es/size.js'
import isstr from 'wsemi/src/isstr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isenum from 'wsemi/src/isenum.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import ispm from 'wsemi/src/ispm.mjs'
import genPm from 'wsemi/src/genPm.mjs'
import pm2resolve from 'wsemi/src/pm2resolve.mjs'
import cdbl from 'wsemi/src/cdbl.mjs'
import cint from 'wsemi/src/cint.mjs'
import genErr from 'wsemi/src/genErr.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import fsCreateFile from 'wsemi/src/fsCreateFile.mjs'
import fsWriteText from 'wsemi/src/fsWriteText.mjs'
import genID from 'wsemi/src/genID.mjs'
import now2strp from 'wsemi/src/now2strp.mjs'
import delay from 'wsemi/src/delay.mjs'
import getTrace from 'wsemi/src/getTrace.mjs'
import getDiag from 'wsemi/src/getDiag.mjs'
import execProcessKillPid from 'wsemi/src/execProcessKillPid.mjs'
import buildHtml from './buildHtml.mjs'
import errToMsg from './errToMsg.mjs'
import routeLibs from './libRoutes.mjs'
import ensureBins from './ensureBins.mjs'


//調用chrome免安裝版, 須至just-cool.net下載:
//https://blog.just-cool.net/google-chrome-portable/


//timeIdle, alive模式閒置自動關閉常駐瀏覽器之時間(ms)
let timeIdle = 60 * 60 * 1000 //1hr


//timeClose, 關閉瀏覽器之允許時長(ms), 只對曾有呼叫給opt.timeout之瀏覽器生效: 主程序卡死時browser.close()不會返回, 超過即確認pid後樹狀強制結束
//取10秒: 正常關閉為秒級以內, 負載高時亦遠小於此; 過短會誤殺關閉較慢之健康瀏覽器, 過長則拖長逾時後之處置
let timeClose = 10 * 1000


//timeProbe, 輔助探測之允許時長(ms), 只對給了opt.timeout之呼叫生效: 啟動後經CDP取瀏覽器主程序pid、逾時後關閉卡住之頁面、強制結束後確認連線已斷
//取5秒: 這些操作正常為毫秒級; 過短會把回應較慢之健康瀏覽器誤判為卡死而重啟(牽連並發呼叫), 過長則拖長逾時後之處置
let timeProbe = 5 * 1000


//timeSettle, 頁面靜止之觀察窗(ms): 長度同playwright之networkidle(500ms), 但自load與最後一次網路活動起算, 並以頁面自身之計時器量測(見waitPageSettled)
let timeSettle = 500


//timeSettleMax, 等待頁面靜止之上限(ms), 同載入、funPageWait與截圖之時限; 超過不視為失敗而續往下(如document.open後未close致永不load之頁面, 仍維持出圖)
let timeSettleMax = 60 * 1000


//timePageWait, funPageWait之等待上限(ms); timePoll, 其偵測間隔(ms)
let timePageWait = 60 * 1000
let timePoll = 200


//ctxMax, alive模式每個常駐瀏覽器之context上限(各scale合計, 見getContext), 超過即逐出最久未用者並關閉之(使用中者待其呼叫結束才關閉)
//取8: 一般使用端只用少數幾種scale(1~3)與數張同時, 8足以全部常駐而不反覆重建; 上限使scale取任意值(如依圖寬換算之小數)或同時張數很多之長駐行程不致無限累積context
let ctxMax = 8


//尺寸上限(規則R21第2項; h2p1105以本套件自帶chrome無頭實測, single與alive相同, 實測表見sgud/rule/rulebook_page.md之R21): 超過即以固定訊息reject(先於取得與啟動瀏覽器), 不開放opt
//widthMax, viewport寬(css px): 實測1e6可出圖(約2秒), 1e7截圖失敗, 超過1e7由CDP拒絕; 取1e5, 為實測可行者之1/10
let widthMax = 100000
//heightMax, viewport高(css px): 耗時隨高度急增, 1e5約7秒、2e5約54秒(已近載入步驟之60秒時限)、3e5以上載入或設定viewport卡住至逾時; 取65536(約2.5秒), 為2e5之約1/3
let heightMax = 65536
//scaleMax, deviceScaleFactor: 實測1×1之頁面取1e4可出圖, 1e5截圖失敗; 取1000, 為實測可行者之1/10(輸出之邊長與像素數另受下列二者限制)
let scaleMax = 1000
//outEdgeMax, 輸出圖之寬或高(像素, 即寬或高×scale): 實測寬1e6可出圖, 寬2e6截圖回傳空資料; 高5e5可出圖; 取5e5, 為寬實測可行者之1/2
let outEdgeMax = 500000
//pixelMax, 輸出圖之像素數(寬×高×scale²): 實測2.68e8可出圖(約16秒, 記憶體約5GB), 1e8約4~5秒(約1.5GB); 每像素皆不同色之最壞內容PNG約3位元組/像素、base64約4字元/像素,
//1e8之base64約4e8字元, 低於Node字串長度上限(536870888)之3/4; 取1e8
let pixelMax = 100000000


//timeRetry, 每次嘗試失敗後至再試之等待(ms)
let timeRetry = 5 * 1000


//optKeys, opt之全部鍵(debug另由getOptReader讀), 於進入點依序一次讀完(快照, 規則R24): 其後呼叫端改寫、刪除或加上之鍵不影響進行中之呼叫; 診斷用之funLog排在最後(dspec〈輸入參數之檢測機制〉V11)
let optKeys = [
    'mode',
    'executablePath',
    'fdHtml',
    'fdErr',
    'modeHeadless',
    'stylesHead',
    'scriptsHead',
    'execJsHead',
    'execJsPost',
    'funGetUrl',
    'funPageWait',
    'rejectOnPageError',
    'retry',
    'funRetry',
    'timeout',
    'onTrace',
    'logDetail',
    'writeError',
    'funLog',
]


//fixedSet, 本套件自身以固定詞彙組成之錯誤(不含外來值), exec據以原樣轉回而不再改寫(規則R23); 以WeakSet登記, 判定時不讀錯誤物件之屬性
let fixedSet = new WeakSet()


//fixedErr, 建立固定詞彙之錯誤並登記
let fixedErr = (msg) => {
    let e = new Error(msg)
    fixedSet.add(e)
    return e
}


//launchCauses, 啟動失敗之固定詞彙錯誤(launchBrowser所建) -> 供exec交診斷出口之錯誤(規則R23): w-playwright經funLog交出之原錯誤, 沒有者(啟動前即拒絕)為w-playwright之錯誤本身
let launchCauses = new WeakMap()


//stepMap, 待轉為固定訊息之步驟失敗(stepErr所建): 錯誤物件 -> { step, cause }, cause為原錯誤
let stepMap = new WeakMap()


//stepErr, 建立步驟失敗之待轉錯誤(帶步驟名與原錯誤), 由exec轉為固定訊息並把原錯誤交診斷出口(規則R23)
let stepErr = (step, cause) => {
    let e = new Error(`${step} failed`)
    stepMap.set(e, { step, cause })
    return e
}


//protoGens, isGenFun, 是否為產生器函數(含非同步者): 呼叫後只回傳迭代器, 函數本體不執行, 不能作為頁面內之偵測函數; 以函數之原型判定, 無法讀取原型者(已撤銷之Proxy)視為不是
let protoGens = [function* () {}, async function* () {}].map((f) => Object.getPrototypeOf(f))
let isGenFun = (v) => {
    try {
        return isfun(v) && protoGens.includes(Object.getPrototypeOf(v))
    }
    catch (err) {
        return false
    }
}


//toAbs, 路徑以當下之工作目錄轉為絕對, 呼叫端其後切換工作目錄不影響(dspec〈輸入參數之檢測機制〉V25); 取不到工作目錄(如該資料夾已被刪除)者維持原字串: 本次未必用到該路徑, 用到時由該步驟以固定訊息失敗(規則R23)
let toAbs = (p) => {
    try {
        return path.resolve(p)
    }
    catch (err) {
        return p
    }
}


//isObj, 是否可為WeakSet/WeakMap之鍵
let isObj = (v) => {
    return (typeof v === 'object' && v !== null) || typeof v === 'function'
}


//常駐瀏覽器狀態(模組層單例), 供alive模式使用
//gen為現行世代{ id, pmBrowser, ctxs, browser, guarded, pmPid, pid }: pmBrowser為launchBrowser之Promise, browser為其解決後之瀏覽器(啟動中為undefined), ctxs為常駐context之集合(Set, 依最近取用排序, 至多ctxMax項, 每項同時只供一個呼叫使用, 見getContext);
//guarded為曾有呼叫給opt.timeout(才限時關閉並可強制結束), pmPid與pid為經CDP取得之瀏覽器主程序pid(guarded呼叫才取, 未取得為undefined, 取不到為null); null代表下次呼叫須啟動新世代
//live為瀏覽器仍可取用(已開始關閉或已斷線者為false), use為使用中之呼叫數
let gen = null
let gensRetired = new Set() //已作廢(不再供新呼叫取用)而瀏覽器尚未關閉完成之世代: 仍有呼叫使用中者待其全部結束才關閉(見retireGen)
let wakes = new Set() //等待重試中之alive呼叫之喚醒函數, WHtml2png.close()時全部呼叫
let genSeq = 0
let closeEpoch = 0 //每次WHtml2png.close()遞增, 其前開始之呼叫不再重試重啟瀏覽器
let refCount = 0 //繪圖中之呼叫數
let timerIdle = null //閒置計時器
let ctxsPartial = new WeakSet() //有函式庫未能由本機供應(改由CDN載入)之context: 用畢不再重用, 使其後之出圖重讀本機檔案(規則R11)


function isWindows() {
    return process.platform === 'win32'
}


//getBundledChrome, 取得套件自帶免安裝chrome之執行檔路徑: 經ensureBins取得檔案組chrome(首次使用時下載或自鏡像取得並校驗, 之後自快取取得亦校驗), 回傳組內portable/App/Chrome-bin/<chrome版本>/chrome.exe
//chrome版本由清單(bin/manifest.json)之組內路徑決定, 組內須恰有一個, 否則reject帶code為E_MANIFEST之Error
let getBundledChrome = async () => {
    let r = await ensureBins()
    let files = r.bundles.chrome.files
    let ks = Object.keys(files).filter((k) => /^portable\/App\/Chrome-bin\/[^/]+\/chrome\.exe$/.test(k))
    if (ks.length !== 1) {
        throw genErr('E_MANIFEST', `the bundle chrome must have exactly one portable/App/Chrome-bin/<version>/chrome.exe, found ${ks.length}`)
    }
    return files[ks[0]]
}


//getLaunchOpt, 組合chromium啟動參數, alive與single模式共用
let getLaunchOpt = (executablePath, modeHeadless) => {

    //headless, playwright僅支援布林, modeHeadless=false時顯示UI, 其餘視為無頭
    let headless = modeHeadless !== false

    //launchOpt
    let launchOpt = {
        headless,
        timeout: 60 * 1000, //延長launch timeout
        args: [
            '--lang=en-US', //未指定font-family時預設字型依瀏覽器UI語系解析, zh-TW系統會變成微軟正黑(無襯線), 固定en-US使其與puppeteer時代輸出一致(Times New Roman襯線)
            '--no-sandbox',
            '--disable-gpu',
            '--disable-dev-shm-usage',
            '--disable-sync',
            '--disable-extensions',
            '--disable-default-apps',
            '--metrics-recording-only',
            '--mute-audio',
            '--no-first-run',
            '--safebrowsing-disable-auto-update',
        ],
    }
    if (isestr(executablePath)) {
        launchOpt.executablePath = executablePath
    }

    return launchOpt
}


//launchBrowser, 啟動瀏覽器, alive與single模式共用之唯一啟動點: 一律經w-playwright啟動(每次啟動之命令列恰一個--disable-features, 含Playwright預設清單與守門功能AutofillAiWalletPrivatePasses, 見README), 不直接呼叫playwright-core
//w-playwright之失敗為帶code之固定詞彙Error(E_LAUNCH、E_LAUNCH_TIMEOUT、E_LOGON_GUARD、E_ENV、E_PW_VERSION等), 本套件之reject為字串而會失去code, 故改為訊息'[錯誤碼] 說明'之Error(同取不到自帶chrome時之格式)
//其Playwright原錯誤(含執行檔路徑與命令列)w-playwright只經其funLog交出, 登記於launchCauses; 啟動前即拒絕(環境變數、版本不符、登入守門)而沒有原錯誤者, 登記w-playwright之錯誤本身. 由使用該瀏覽器之各呼叫各自交其診斷出口(規則R23), 每次失敗恰一則; alive之並發呼叫共用一次啟動, 故不於此直接輸出
let launchBrowser = (executablePath, modeHeadless) => {
    let causes = []
    let funLog = (label, safe, detail) => {
        if (label === 'launch-error' || label === 'hook-error') {
            causes.push(detail)
        }
    }
    return wpw.launchChromium({ ...getLaunchOpt(executablePath, modeHeadless), funLog })
        .catch((err) => {
            let code = get(err, 'code')
            if (isestr(code)) {
                let e = fixedErr(`[${code}] ${errToMsg(err)}`) //w-playwright之訊息為固定詞彙(其錯誤契約), 原樣轉回
                launchCauses.set(e, causes.length > 0 ? causes[causes.length - 1] : err)
                throw e
            }
            throw err //依w-playwright之契約不可達, 若有則由exec轉為固定訊息
        })
}


//newContext,建立context並攔截模板之函式庫網址改由本機供應, 失敗時關閉已建立之context; 本機檔案讀不到者不視為失敗, 經onLibFail(mod, err)通知並記於ctxsPartial
let newContext = async (browser, scale, onLibFail) => {
    let context = await browser.newContext({
        viewport: {
            width: 1280,
            height: 720,
        },
        deviceScaleFactor: scale,
    })
    try {
        await routeLibs(context, (mod, err) => {
            ctxsPartial.add(context)
            onLibFail(mod, err)
        })
    }
    catch (err) {
        await context.close()
            .catch(() => {})
        throw err
    }
    return context
}


//raceLimit, 限時等待pm(Promise或回傳Promise之函數, 函數於計時器建立後才呼叫, 使其同步前置耗時亦計入), 超過ms回傳vTimeout; 計時器於結果確定後一律清除, 不留計時器使Node行程可立即退出
let raceLimit = async (pm, ms, vTimeout) => {
    let timer = null
    try {
        let pmTimer = new Promise((resolve) => {
            timer = setTimeout(() => {
                resolve(vTimeout)
            }, ms)
        })
        let p = isfun(pm) ? pm() : pm
        return await Promise.race([p, pmTimer])
    }
    finally {
        clearTimeout(timer)
    }
}


//dropPm, 不採用使用端所給之值, 其為Promise者其後失敗亦不成為未處理之拒絕; 須為模組層之獨立函數: 其閉包只含該值, 寫成流程內之箭頭函數則該次呼叫之內容隨永不完成之Promise一直保留(規則R17第7點)
let dropPm = (v) => {
    pm2resolve(() => v)()
}


//hookBox, 把pm之結果轉交box: 掛在外部Promise上之回呼只持有box(獨立函數, 其閉包不含呼叫端之變數), box清空後外部Promise即不再牽連任何物件
let hookBox = (pm, box) => {
    Promise.resolve(pm)
        .then((v) => {
            if (box.resolve !== null) {
                box.resolve(v)
            }
        }, (err) => {
            if (box.reject !== null) {
                box.reject(err)
            }
        })
}


//waitDetach, 等待使用端所給之Promise(可能永不完成, 亦可能被多次回傳同一個), 回傳{ pm, detach }: pm為其結果; detach使pm立即以null解決並清空box, 其後外部Promise只持有空的box, 不保留本次嘗試之網頁內容、選項與回調(規則R17第7點)
let waitDetach = (pm) => {
    let box = { resolve: null, reject: null }
    let pmOut = new Promise((resolve, reject) => {
        box.resolve = resolve
        box.reject = reject
    })
    hookBox(pm, box)
    let detach = () => {
        let resolve = box.resolve
        box.resolve = null
        box.reject = null
        resolve(null)
    }
    return {
        pm: pmOut,
        detach,
    }
}


//trackPage, 追蹤頁面之load與網路活動, 須於載入前呼叫; st.tActive為最後一次活動時刻, st.nActive為活動累計數, st.inflight為進行中之請求, st.onIdle於進行中之請求清空或頁面關閉時呼叫
let trackPage = (page) => {
    let st = {
        tActive: 0,
        nActive: 0,
        inflight: new Set(),
        onIdle: null,
    }
    let active = () => {
        st.tActive = Date.now()
        st.nActive++
    }
    let idle = () => {
        if (st.onIdle) {
            st.onIdle()
        }
    }
    let done = (r) => {
        st.inflight.delete(r)
        active()
        if (st.inflight.size === 0) {
            idle()
        }
    }
    page.on('load', active)
    page.on('request', (r) => {
        st.inflight.add(r)
        active()
    })
    page.on('requestfinished', done)
    page.on('requestfailed', done)
    page.on('close', idle)
    return st
}


//waitPageSettled, 等待頁面確實完成才可檢查頁面錯誤或截圖, 回傳結果字串, 不拋錯(未達成者續往下, 由其後之步驟自然反應):
//'settled'已靜止; 'no-load'限時內未load或頁面已關閉; 'busy'限時內未能靜止(持續有請求); 'no-timer'頁面計時器未回應(主執行緒卡住或setTimeout被頁面取代); 'error'頁面內等待反覆失敗(如持續導覽)
//playwright之networkidle只是Node端之500ms計時器(無請求進行中即起算), 與頁面執行進度無關: 頁面解析或執行腳本耗時超過500ms(負載高、腳本大、同步運算)時會早於頁尾腳本與load, 此時頁面錯誤尚未發生、內容尚未繪製, 故須另行保證:
//1. load: 解析完成、同步腳本與load事件處理皆已執行, 其間之頁面錯誤與load事件循同一連線依序送達, load送達時錯誤必已收到
//2. 靜止窗: 自load與最後一次網路活動起timeSettle內無請求, 且以頁面自身之計時器等待: 頁面計時器依到期時間排序, 故load前所設且延遲不超過timeSettle之計時器必先執行(不論主執行緒多忙), 其引發之請求亦被追蹤, 未處理之rejection亦已回報; 頁面內等待之回應與頁面錯誤亦循同一連線依序送達
let waitPageSettled = async (page, st) => {
    let tEnd = Date.now() + timeSettleMax
    let left = () => tEnd - Date.now()
    let nError = 0
    while (true) {

        //load, 導覽至新文件時等待新文件之load
        let loaded = await Promise.resolve()
            .then(() => page.waitForLoadState('load', { timeout: Math.max(left(), 1) }))
            .then(() => true, () => false)
        if (!loaded) {
            return 'no-load'
        }

        //inflight, 等待進行中之請求結束
        let idle = await raceLimit(new Promise((resolve) => {
            st.onIdle = () => {
                resolve(true)
            }
            if (st.inflight.size === 0) {
                resolve(true)
            }
        }), Math.max(left(), 1), false)
        st.onIdle = null
        if (!idle) {
            return 'busy'
        }

        //window, 以頁面自身之計時器等到靜止窗結束; 已過亦至少往返頁面一次(取1ms), 使已到期之計時器與已排入之回報先執行
        let nActive = st.nActive
        let ms = Math.min(Math.max(timeSettle - (Date.now() - st.tActive), 1), timeSettle)
        let r = await raceLimit(
            Promise.resolve().then(() => page.evaluate((v) => new Promise((resolve) => {
                setTimeout(resolve, v)
            }), ms)).then(() => 'ok', () => 'error'),
            Math.max(left(), 1),
            'no-timer',
        )
        if (r === 'no-timer') {
            return r
        }
        if (r === 'error') {

            //導覽使執行環境銷毀時重新等待新文件, 其他原因(如頁面已關閉)於下一輪等待load時結束; 限次數免持續導覽或頁面內持續拋錯時空轉
            nError++
            if (nError >= 5) {
                return r
            }
            continue
        }

        //check, 窗內無新活動即靜止, 否則再等一個窗
        if (st.nActive === nActive) {
            return 'settled'
        }
        if (left() <= 0) {
            return 'busy'
        }

    }
}


//waitPageFun, 於頁面內執行使用端之fun直到其值為真(規則R18第4點), 逾timePageWait拋錯; fun拋錯或其Promise被拒絕亦拋錯
//同步函數: 由playwright於頁面內每timePoll毫秒執行一次, 回傳真值即完成
//非同步函數(回傳Promise者): playwright只等其落定而不看其值(Promise本身恆為真), 故另以所得handle之值判定, 為假則timePoll毫秒後再執行
//判定時執行環境已銷毀(頁面導覽)者, 於新文件重新等待(playwright於等待期間遇導覽亦同); 至少留timeProbe供判定, 使接近上限才完成者仍成立
let waitPageFun = async (page, fun) => {
    let tEnd = Date.now() + timePageWait
    let ms = timePageWait
    while (ms > 0) {
        let h = await page.waitForFunction(fun, null, { polling: timePoll, timeout: ms })
        let done = await raceLimit(
            h.evaluate((v) => !!v).catch(() => false),
            Math.max(tEnd - Date.now(), timeProbe),
            false,
        )
        if (done) {
            return
        }
        await delay(timePoll)
        ms = tEnd - Date.now()
    }
    throw new Error(`funPageWait is not completed in ${timePageWait}ms`) //非固定詞彙錯誤, 由exec轉為'funPageWait failed (Error)', 同playwright逾時者
}


//isPid, 是否為可用之行程pid(1至2147483647之整數, 同execProcessKillPid之範圍)
let isPid = (pid) => {
    return iseint(pid, { use: 'int32', min: 1 })
}


//isConnected, 回傳瀏覽器是否仍與本行程連線: true/false, 無法判定(isConnected拋錯)回傳null
let isConnected = (browser) => {
    try {
        return browser.isConnected() === true
    }
    catch (err) {
        return null
    }
}


//getBrowserPid, 經本瀏覽器之CDP連線取得其主程序pid; 須於瀏覽器仍可回應時取得(卡死後CDP已不回應), 逾timeProbe或失敗回傳null, 不拋錯
//pid出自本實例所啟動之瀏覽器自身的連線, 為其後強制結束時確認歸屬之依據
let getBrowserPid = async (browser) => {
    let core = async () => {
        let cdp = await browser.newBrowserCDPSession()
        try {
            let { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
            let r = processInfo.find((v) => v.type === 'browser')
            return r && isPid(r.id) ? r.id : null
        }
        finally {
            try {
                cdp.detach().catch(() => {})
            }
            catch (err) {}
        }
    }
    return raceLimit(core().catch(() => null), timeProbe, null)
}


//waitDisconnected, 等待瀏覽器斷線事件(行程結束後playwright發出disconnected), 限時內未斷線回傳false
let waitDisconnected = async (browser) => {
    let off = () => {}
    let pm = new Promise((resolve) => {
        let fn = () => {
            resolve(true)
        }
        try {
            browser.on('disconnected', fn)
            off = () => {
                browser.off('disconnected', fn)
            }
        }
        catch (err) {}
        if (isConnected(browser) === false) {
            resolve(true)
        }
    })
    let r = await raceLimit(pm, timeProbe, false)
    try {
        off()
    }
    catch (err) {}
    return r
}


//killBrowser, 確認pid仍是本實例所啟動之瀏覽器才樹狀強制結束(wsemi execProcessKillPid, Windows為taskkill /T /F, 不用child.kill()), 回傳結果字串:
//'killed'已結束且確認斷線; 'gone'瀏覽器已斷線(與本行程之連線已斷, 無須也不可再殺); 'no-pid'pid未取得(無法確認歸屬)不殺; 'unverified'連線狀態無法判定不殺; 'failed'結束指令失敗或逾時; 'unconfirmed'已下結束指令但限時內未見斷線
//歸屬確認: pid取自本瀏覽器自身之CDP連線, 且本瀏覽器仍連線中(playwright於行程結束時才發disconnected, 行程仍在時作業系統不會將該pid配給他人; 已斷線則不殺, 避免pid被重用時誤殺他人行程)
//pid可為數字或回傳數字之函數(結束當下才取值, 使關閉等待期間才查得之pid仍可用)
let killBrowser = async (browser, pidOrFun, trace) => {
    let result = ''
    let pid = isfun(pidOrFun) ? pidOrFun() : pidOrFun
    let connected = isConnected(browser)
    if (!isPid(pid)) {
        result = 'no-pid'
    }
    else if (connected === false) {
        result = 'gone'
    }
    else if (connected === null) {
        result = 'unverified'
    }
    else {
        let ok = await execProcessKillPid(pid, { timeout: timeProbe }).then(() => true, () => false) //逾時者其結束指令(taskkill)亦被終止
        if (ok) {
            result = (await waitDisconnected(browser)) ? 'killed' : 'unconfirmed'
        }
        else {
            result = isConnected(browser) === false ? 'gone' : 'failed'
        }
    }
    if (trace) {
        trace('browser-kill', { result, pid: isPid(pid) ? pid : null })
    }
    return result
}


//closeBrowser, 限時關閉瀏覽器: timeClose內未關閉(主程序卡死)則經killBrowser強制結束; 回傳'closed'或killBrowser之結果字串
//browser.close()成功、(拋錯但已斷線)或關閉期間連線已斷(disconnected)視為已關閉; 拋錯而仍連線者不是已關閉, 立即走killBrowser
//關閉期間斷線即視為已關閉: playwright之close()於斷線後仍等行程結束與刪除暫存設定檔才返回, 負載高時實測斷線後逾10秒才返回(h2p1079), 不得因此判為卡死; close()於背景續完成
let closeBrowser = async (browser, pid, trace) => {
    if (trace) {
        trace('browser-close-start', {})
    }
    let onDisconnected = null
    let closed = await raceLimit(
        () => new Promise((resolve) => {
            onDisconnected = () => {
                resolve(true)
            }
            try {
                browser.once('disconnected', onDisconnected) //須於呼叫close()前掛上
            }
            catch (err) {}
            Promise.resolve()
                .then(() => browser.close())
                .then(() => true, () => isConnected(browser) === false)
                .then(resolve)
        }),
        timeClose,
        false,
    )

    //off, 不論已斷線(once已自行移除)、close()已返回或限時已到(未斷線亦未返回, 瀏覽器卡住)皆移除所掛之監聽, 不隨卡住之瀏覽器物件留存(規則R17第6點)
    try {
        browser.off('disconnected', onDisconnected)
    }
    catch (err) {}

    if (trace) {
        trace('browser-close', { closed })
    }
    if (closed) {
        return 'closed'
    }
    return killBrowser(browser, pid, trace)
}


//ensurePid, 取得世代之瀏覽器主程序pid(取得後每世代共用), 回傳pid或null; 取不到時不永久快取, 下一個給timeout之呼叫再試一次(每世代最多2次, 免瀏覽器持續無回應時每次呼叫都多等timeProbe)
let ensurePid = (g, browser) => {
    if (g.pmPid === undefined) {
        g.pidTries++
        g.pmPid = getBrowserPid(browser)
            .then((pid) => {
                g.pid = pid
                if (pid === null && g.pidTries < 2) {
                    g.pmPid = undefined
                }
                return pid
            })
    }
    return g.pmPid
}


//getGen, 取得現行世代, 無則lazy啟動; 併發呼叫共用同一個launch Promise
let getGen = (executablePath, modeHeadless) => {

    if (gen === null) {

        //g, 同步指派gen, 同一tick後之併發呼叫直接取得同一世代, 不會重複launch
        let g = {
            id: ++genSeq,
            pmBrowser: null,
            ctxs: new Set(),
            browser: undefined,
            guarded: false,
            pmPid: undefined,
            pidTries: 0,
            pid: undefined,
            pmClose: undefined,
            live: true,
            use: 0,
        }
        g.pmBrowser = launchBrowser(executablePath, modeHeadless)
            .then((browser) => {

                //browser
                g.browser = browser

                //disconnected, 瀏覽器意外死亡時, 若仍為現行世代則歸零, 使下次呼叫重新啟動; 已無瀏覽器可關, 一併清除閒置計時器使行程可自然結束
                browser.on('disconnected', () => {
                    g.live = false
                    if (gen === g) {
                        gen = null
                        scheduleIdleClose()
                    }
                })

                return browser
            })
            .catch((err) => {

                //啟動失敗, 若仍為現行世代則歸零, 使下次呼叫可重試啟動
                if (gen === g) {
                    gen = null
                }

                return Promise.reject(err)
            })
        gen = g

    }

    return gen
}


//startClose, 開始關閉指定世代之瀏覽器, 只由closeGen呼叫一次, 回傳關閉之結果(見closeGen)
let startClose = async (g, trace) => {

    //未曾給opt.timeout之世代: 不限時等待啟動與關閉
    if (g.guarded !== true) {
        await g.pmBrowser
            .then((browser) => {
                return browser.close()
            })
            .catch(() => {})
        return null
    }

    //尚在啟動: 完成後取pid再關閉(背景之處置經trace通知, 可能在呼叫已返回之後)
    if (g.browser === undefined) {
        return g.pmBrowser
            .then(async (browser) => {
                await ensurePid(g, browser)
                return closeBrowser(browser, () => g.pid, trace)
            })
            .catch(() => 'failed')
    }

    return closeBrowser(g.browser, () => g.pid, trace)
}


//closeGen, 立即關閉指定世代(不論是否仍有呼叫使用中); 若其為現行世代先歸零, 使後續呼叫直接啟動新世代, 不會取得關閉中之瀏覽器
//曾有呼叫給opt.timeout之世代(guarded)才限時關閉並可強制結束, 回傳'closed'或killBrowser之結果字串, 啟動中(尚無瀏覽器可關)不等待(啟動期間無從取得pid)而回傳'pending', 於啟動完成後在背景關閉;
//未曾給opt.timeout之世代不限時等待啟動與關閉, 回傳null
//同一世代之關閉(各呼叫之逾時處置、作廢、close()、閒置關閉)共用同一次處置, 不重複關閉或結束: 先登記g.pmClose才開始關閉, 使browser-close-start之回呼內呼叫WHtml2png.close()者亦共用之
let closeGen = async (g, trace = null) => {
    if (!g) {
        return null
    }
    g.live = false
    if (gen === g) {
        gen = null
    }
    if (g.pmClose === undefined) {
        g.pmClose = genPm()
        g.pmClose.resolve(startClose(g, trace)
            .then((r) => {
                gensRetired.delete(g)
                return r
            }))
    }
    if (g.guarded === true && g.browser === undefined) {
        return 'pending'
    }
    return g.pmClose
}


//holdGen, 登記本呼叫使用中之世代, 回傳釋放函數(只執行一次); 已作廢之世代於最後一個使用者釋放時關閉(不等待, 不拖住該呼叫之收尾)
let holdGen = (g) => {
    g.use++
    let held = true
    return () => {
        if (!held) {
            return
        }
        held = false
        g.use--
        if (g.use === 0 && gensRetired.has(g)) {
            closeGen(g)
        }
    }
}


//retireGen, 作廢發生瀏覽器層錯誤之世代(規則R12): 立即不再供新呼叫取用; 無呼叫使用中即關閉並等待其完成, 仍有其他呼叫使用中者不中斷之, 待其全部結束才關閉
let retireGen = async (g, trace) => {
    if (gen === g) {
        gen = null
    }
    if (g.pmClose === undefined) { //已在關閉或已關閉者(如WHtml2png.close())不再登記
        gensRetired.add(g)
    }
    if (g.use === 0) {
        await closeGen(g, trace)
    }
}


//closeCtx, 關閉不再使用之context: 不等待(瀏覽器卡住時close()可能不返回, 不得拖住呼叫之收尾), 尚在建立者於建立完成後關閉, 建立失敗或關閉失敗皆忽略
let closeCtx = (ent) => {
    ent.pm
        .then((context) => {
            return context.close()
        })
        .catch(() => {})
}


//evictCtx, 世代之context超過ctxMax時逐出最久未用者(g.ctxs依最近取用排序, 最前者最久未用): 未使用中即關閉, 使用中者待其呼叫釋放後才關閉(不影響進行中之請求), 經trace通知'context-evict'
let evictCtx = (g, trace) => {
    while (g.ctxs.size > ctxMax) {
        let ent = g.ctxs.values().next().value
        g.ctxs.delete(ent)
        ent.evicted = true
        if (trace) {
            trace('context-evict', { scale: ent.scale, busy: ent.busy })
        }
        if (!ent.busy) {
            closeCtx(ent)
        }
    }
}


//hasNoPage, context是否已無任何分頁; 無法判定者視為仍有
let hasNoPage = (context) => {
    try {
        return context.pages().length === 0
    }
    catch (err) {
        return false
    }
}


//getContext, 取得指定deviceScaleFactor之常駐context, playwright之deviceScaleFactor為context層級故只取用同scale者; 快取綁定世代, 等待啟動期間世代已被關閉(g.live為false)則拋錯, 只是作廢者(retireGen)不中斷; guard為true時另取瀏覽器主程序pid
//獨占(規則R25): 每個context同時只供一個呼叫使用, 取同scale而閒置者之最近用過者, 皆使用中或沒有者新建。同一context之各頁為同一視窗之分頁, 他頁之開啟、關閉或改大小會使該視窗重新排版, 截圖中之頁面其顯示區即被改回視窗大小而得到重複拼貼之圖; 一個視窗只有一個分頁即不發生
//至多ctxMax項, 取用即移至最近使用, 超過即逐出最久未用者(evictCtx); 回傳之release釋放本呼叫之使用(只執行一次): 已被逐出者, 函式庫未能由本機供應者, 或仍有分頁者(關頁失敗, 或網頁自行開啟之分頁)不再重用, 關閉之
let getContext = async (g, scale, guard, trace, onLibFail) => {

    //browser
    let browser = await g.pmBrowser
    if (!g.live) {
        throw fixedErr('resident browser has been closed')
    }

    //pid, 給了opt.timeout之呼叫才取(經CDP, 每世代共用), 供逾時卡死時確認歸屬後強制結束
    if (guard) {
        await ensurePid(g, browser)
        if (!g.live) {
            throw fixedErr('resident browser has been closed')
        }
    }

    //ent, 快取項{ scale, pm, busy, evicted }: pm為context之Promise, busy為使用中(含等待建立期間), evicted為已被逐出; 閒置者中取最近用過者, 使依序之呼叫恆重用同一context
    let ent = [...g.ctxs].filter((v) => v.scale === scale && !v.busy).pop()
    if (ent === undefined) {
        ent = {
            scale,
            pm: newContext(browser, scale, onLibFail),
            busy: false,
            evicted: false,
        }
    }

    //取用即移至最近使用
    ent.busy = true
    g.ctxs.delete(ent)
    g.ctxs.add(ent)

    //evictCtx, 超過上限逐出最久未用者(本項為最近使用, 不會被逐出)
    evictCtx(g, trace)

    let context = null
    try {
        context = await ent.pm
    }
    catch (err) {
        g.ctxs.delete(ent) //建立失敗者不留於快取
        if (!g.live) {
            throw fixedErr('resident browser has been closed') //等待期間世代已被關閉(WHtml2png.close()、瀏覽器斷線)者, 建立失敗係關閉所致(真playwright於瀏覽器關閉時拒絕建立中之newContext), 同建立完成後之比對以常駐瀏覽器已關閉結束, 不交診斷出口、不標世代(規則R20第3點, 外審h2p1105 F1)
        }
        throw Object.assign(stepErr('browser.newContext()', err), { whGen: g }) //瀏覽器已啟動但無法建立context, 屬瀏覽器層錯誤, 附上世代供作廢本世代; 對外為固定訊息, 原錯誤由exec交診斷出口(規則R23)
    }

    //check, 等待context建立期間世代已被關閉(WHtml2png.close()、他呼叫之瀏覽器層逾時)者, 不回傳已關閉世代之context(規則R20第3點)
    if (!g.live) {
        throw fixedErr('resident browser has been closed')
    }

    //release, 釋放本呼叫之使用; 只執行一次(逾時處置與出圖流程收尾可能各自呼叫, 其間可能已由他呼叫取用)
    let released = false
    let release = () => {
        if (released) {
            return
        }
        released = true
        ent.busy = false
        if (ent.evicted || ctxsPartial.has(context) || !hasNoPage(context)) {
            g.ctxs.delete(ent)
            closeCtx(ent)
        }
    }

    return {
        context,
        release,
    }
}


//scheduleIdleClose, 重設閒置計時器, 閒置超過timeIdle且無繪圖中呼叫時自動關閉常駐瀏覽器
let scheduleIdleClose = () => {

    //clear
    clearTimeout(timerIdle)
    timerIdle = null

    //check, 無瀏覽器則無須排程
    if (gen === null) {
        return
    }

    //setTimeout
    timerIdle = setTimeout(() => {
        timerIdle = null
        if (refCount === 0 && gen !== null) {
            closeGen(gen)
        }
    }, timeIdle)

}


//aliveStrategy, 常駐模式: 使用模組層常駐瀏覽器與context, 出圖後不釋放; 只有瀏覽器層錯誤才作廢本呼叫所用之世代
//heal為瀏覽器層逾時之處置(立即關閉, 規則R17), retire為瀏覽器層錯誤之處置(不中斷使用中之其他呼叫, 規則R12), waitRetry為重試前之等待
let aliveStrategy = {
    isAborted: (st) => {
        return st.epoch !== closeEpoch
    },
    acquire: async ({ executablePath, modeHeadless, scale, guard, trace, onToken, onLibFail }) => {

        //g, 先同步取得本呼叫所等待之世代並回報, 使逾時時關閉的是本呼叫所用者, 而非當下之現行世代
        let g = getGen(executablePath, modeHeadless)
        onToken(g)
        if (guard) {
            g.guarded = true
        }

        //releaseGen, 自此至釋放為使用中; 取得context失敗者立即釋放
        let releaseGen = holdGen(g)
        try {
            let r = await getContext(g, scale, guard, trace, onLibFail)
            return {
                context: r.context,
                release: async () => {

                    //只釋放本呼叫對context與世代之使用(被逐出之context、作廢之世代於全部釋放後關閉), 常駐瀏覽器交由閒置計時器或WHtml2png.close()關閉
                    r.release()
                    releaseGen()
                    return null

                },
                token: g,
            }
        }
        catch (err) {
            releaseGen()
            throw err
        }
    },
    heal: async (token, trace) => {
        return closeGen(token, trace)
    },
    retire: retireGen,
    waitRetry: async (st) => {

        //可由WHtml2png.close()提早結束(計時器隨之清除, 使行程可立即退出); 事件回呼內已呼叫close()者不等待
        if (aliveStrategy.isAborted(st)) {
            return
        }
        let wake = null
        let pm = new Promise((resolve) => {
            wake = resolve
        })
        wakes.add(wake)
        await raceLimit(pm, timeRetry)
        wakes.delete(wake)

    },
}


//singleStrategy, 單次模式: 每次啟動新瀏覽器, 出圖後即關閉釋放
let singleStrategy = {
    isAborted: () => {
        return false
    },
    acquire: async ({ executablePath, modeHeadless, scale, guard, trace, onRelease, onLibFail }) => {

        //browser
        let browser = await launchBrowser(executablePath, modeHeadless)

        //pid, 給了opt.timeout之呼叫才取(經CDP), 供逾時卡死時確認歸屬後強制結束; 結束當下才取值(取pid期間逾時亦可用)
        let pid = null

        //pmRelease, 釋放只執行一次: 逾時處置與出圖流程收尾可能各自呼叫, 共用同一次關閉; 給了opt.timeout者以closeBrowser限時關閉
        let pmRelease = null
        let release = () => {
            if (pmRelease === null) {
                if (guard) {
                    pmRelease = closeBrowser(browser, () => pid, trace)
                }
                else {
                    pmRelease = browser.close()
                }
            }
            return pmRelease
        }

        //onRelease, 啟動完成即回報釋放函數, 使其後取pid或建立context卡住而逾時時, 逾時處置仍能關閉本瀏覽器
        onRelease(release)

        if (guard) {
            pid = await getBrowserPid(browser)
        }

        //context
        let context = null
        try {
            context = await newContext(browser, scale, onLibFail)
        }
        catch (err) {
            //建立context失敗須關閉已啟動之瀏覽器避免洩漏; 對外為固定訊息, 原錯誤由exec交診斷出口(規則R23)
            await release()
                .catch(() => {})
            throw stepErr('browser.newContext()', err)
        }

        return {
            context,
            release,
            token: null,
        }
    },
    heal: async () => {
        return null
    },
    retire: async () => {},
    waitRetry: async () => {
        await delay(timeRetry)
    },
}


//core, alive與single共用之出圖流程: 驗證輸入, 組合html, 依strategy取得context, 開page載入渲染截圖, 失敗重試, 回傳base64; reject一律為錯誤訊息字串
//st為本次呼叫開始時之狀態(進入點於讀取選項之前記下, alive用於判斷其後是否被WHtml2png.close())
async function core(width, height, scale, html, rd, st, strategy) {

    //rd, opt之逐鍵讀取(進入點以wsemi getOptReader建立並讀完各鍵, 整次呼叫共用): 只讀一般物件之自有屬性, 每鍵只取一次。規則R24: 一般之鍵給了而無效即改用預設(opt.debug為true時警告); 安全相關之鍵(執行檔路徑、寫入目標)以rd.strict系讀取, 給了而無效即拒絕

    //executablePath, 安全相關(執行檔路徑): 給了而非字串即拒絕, 不改用自帶之chrome; 未給(undefined、null、空字串)使用套件自帶之免安裝chrome, 皆經launchBrowser(w-playwright)啟動
    let executablePath = rd.strict('executablePath', '', (v) => typeof v === 'string', 'a string')

    //fdHtml, fdErr, 安全相關(寫入目標): 給了而無效即拒絕(不論本次是否寫入); 未給取'./_convertTemp'
    //winName, Windows上含保留名(如con、NUL)或以點、空白結尾之路徑段者亦拒絕: 其他程式無法開啟或刪除該類資料夾
    //toAbs, 檢測後於任何等待之前轉為絕對路徑
    let fdHtml = toAbs(rd.strictPath('fdHtml', './_convertTemp', { nonBlank: true, winName: true }))
    let fdErr = toAbs(rd.strictPath('fdErr', './_convertTemp', { nonBlank: true, winName: true }))

    //isWindows, 套件自帶之免安裝chrome只有Windows版, 故未指定executablePath時須為Windows
    if (!isWindows() && executablePath === '') {
        return Promise.reject('operating system is not windows, the bundled portable chrome supports windows only, please give opt.executablePath')
    }

    //width, height, 帶預設值之位置參數視同opt鍵(dspec〈輸入參數之檢測機制〉K2、K3): 先以有效數字判定(數字或數字字串, 有限, 四捨五入後須>=1即>=0.5), 非預期之輸入改用預設(同WHtml2png之預設700、400), 有效者才取整
    if (!isenum(width, { min: 0.5 })) {
        width = 700
    }
    width = cint(width)
    if (!isenum(height, { min: 0.5 })) {
        height = 400
    }
    height = cint(height)

    //scale, 同上: 有效正數原值使用(deviceScaleFactor可為小數), 非預期之輸入改用預設3
    if (!isenum(scale, { gt: 0 })) {
        scale = 3
    }
    scale = cdbl(scale)

    //check size, 尺寸上限(規則R21第2項, 常數見模組層widthMax等): 先於取得與啟動瀏覽器, 訊息為固定詞彙與程式常數, 不回顯所給之值(dspec V19格式、V20)
    if (width > widthMax) {
        return Promise.reject(`invalid width: must be at most ${widthMax}`)
    }
    if (height > heightMax) {
        return Promise.reject(`invalid height: must be at most ${heightMax}`)
    }
    if (scale > scaleMax) {
        return Promise.reject(`invalid scale: must be at most ${scaleMax}`)
    }
    if (width * scale > outEdgeMax) {
        return Promise.reject(`invalid width * scale: must be at most ${outEdgeMax}`)
    }
    if (height * scale > outEdgeMax) {
        return Promise.reject(`invalid height * scale: must be at most ${outEdgeMax}`)
    }
    if (width * height * scale * scale > pixelMax) {
        return Promise.reject(`invalid width * height * scale^2: must be at most ${pixelMax}`)
    }

    //html
    if (!isestr(html)) {
        return Promise.reject('invalid html: must be a non-empty string')
    }

    //modeHeadless, 無頭(不顯示UI)為預設, false顯示UI
    let modeHeadless = rd.enum('modeHeadless', 'new', [true, false, 'new', 'shell'])

    //isText, isLink, 陣列元素之種類: 字串與有限數字(轉為字串使用); 網址另收URL物件: 其href只讀一次而記於hrefs, 檢測與使用為同一值
    let hrefs = new Map()
    let isText = (v) => isstr(v) || Number.isFinite(v)
    let isLink = (v) => {
        if (isText(v)) {
            return true
        }
        if (!(v instanceof URL)) {
            return false
        }
        if (!hrefs.has(v)) {
            hrefs.set(v, v.href)
        }
        return isstr(hrefs.get(v))
    }

    //readList, 陣列選項(規則R24): 任一元素不屬其種類, 或只有一個元素而為空字串者, 整個鍵視為無效改用[]; 其餘之空白元素(空字串或只有空白)略過。當下即轉為字串陣列, 其後呼叫端改寫原陣列或URL物件不影響本次呼叫
    let readList = (key, check, descItem, desc) => {
        let vs = rd.arr(key, [], { check, desc: descItem }, desc, '[]')
        if (vs.length === 1 && vs[0] === '') {
            rd.warn(key, desc, '[]')
            return []
        }
        return vs.map((v) => hrefs.has(v) ? hrefs.get(v) : `${v}`).filter((v) => v.trim() !== '')
    }

    //stylesHead, scriptsHead
    let stylesHead = readList('stylesHead', isLink, 'a string, a number or a URL object', 'an array (a lone element must be effective)')
    let scriptsHead = readList('scriptsHead', isLink, 'a string, a number or a URL object', 'an array (a lone element must be effective)')

    //execJsHead, execJsPost, 字串視為單一元素之陣列, 空白者視為沒有程式
    let readJs = (key) => {
        let v = rd.read(key)
        if (isstr(v)) {
            return v.trim() === '' ? [] : [v]
        }
        return readList(key, isText, 'a string or a number', 'a string or an array (a lone element must be effective)')
    }
    let execJsHead = readJs('execJsHead')
    let execJsPost = readJs('execJsPost')

    //funGetUrl, funPageWait
    let funGetUrl = rd('funGetUrl', null, isfun, 'a function', 'null')
    let funPageWait = rd('funPageWait', null, isfun, 'a function', 'null')
    if (isGenFun(funPageWait)) {
        rd.warn('funPageWait', 'a function that is not a generator function', 'null')
        funPageWait = null
    }

    //rejectOnPageError, 頁面端未捕捉之例外(pageerror)是否視為失敗
    let rejectOnPageError = rd('rejectOnPageError', false, isbol, 'a boolean', 'false')

    //executablePath
    if (executablePath !== '') {

        //check, 訊息為固定詞彙, 不回顯所給之路徑(dspec V19格式、V20)
        if (!fsIsFile(executablePath, { followLink: true })) {
            return Promise.reject('invalid opt.executablePath: must be an existing file')
        }

        //toAbs, 同fdHtml: 啟動瀏覽器於等待之後才進行
        executablePath = toAbs(executablePath)

    }
    else {

        //getBundledChrome, 經ensureBins取得套件自帶之免安裝chrome(檔案組chrome), 取不到時reject錯誤訊息字串'[錯誤碼] 說明'(錯誤碼如E_OFFLINE_MISSING、E_HASH_MISMATCH): 取wsemi之fsEnsureBins附於錯誤之rejectText(一行, 不帶路徑、網址與sha256), 沒有者(組內chrome.exe非恰一個)以錯誤碼與訊息組成
        let r = await getBundledChrome()
            .then((fp) => {
                return { fp }
            }, (err) => {
                return { err }
            })
        if (r.err !== undefined) {
            return Promise.reject(get(r.err, 'rejectText') || `[${get(r.err, 'code', 'E_ENSURE_BINS')}] ${errToMsg(r.err)}`)
        }
        executablePath = r.fp

    }

    //retry, 總嘗試次數(含第一次); 非1以上之計數整數(含Infinity、超出計數範圍、十六進位字串)取預設3
    let retry = rd.int('retry', 3, { use: 'count', min: 1 }, 'an integer from 1 to 4294967295')

    //funRetry, 每次失敗後(尚有剩餘次數時)是否再試之判定回調
    let funRetry = rd('funRetry', null, isfun, 'a function', 'null')

    //isGiveUp, 使用端是否判定不再試(規則R26): 恰回傳false才是; 拋錯或回傳其他值(含Promise)視為繼續重試, 回傳之Promise被拒絕亦忽略; message同該次即刻結束時之reject字串(不含外部原錯誤與路徑)
    let isGiveUp = (message) => {
        if (funRetry === null) {
            return false
        }
        try {
            let r = funRetry(errToMsg(message), { attempt: iCore, retry })
            dropPm(r)
            return r === false
        }
        catch (err) {
            return false
        }
    }

    //timeout, 單次出圖(每次嘗試)之允許時長(ms), 未給或非預期之輸入(非有效正數、超過計時器上限2147483647、讀取拋錯)視為未給, 不限時(null)
    let timeout = rd.num('timeout', null, { use: 'positive', max: 2147483647 }, 'a positive number not greater than 2147483647')
    if (timeout !== null) {
        timeout = Math.ceil(timeout) //計時器以整數毫秒為粒度(Node截斷小數), 向上取整使不早於所給時長
    }

    //trace, 觀察回調(opt.onTrace), 未給或非函數時為null; 回調屬觀察用途, 不得改變本函數既有行為。以入口讀得之自有值組新物件交給getTrace, 不讓其讀呼叫端之opt(dspec〈輸入參數之檢測機制〉§4)
    let trace = getTrace({ onTrace: rd('onTrace', null, isfun, 'a function', 'null') })

    //diag, 診斷出口(dspec〈診斷輸出與遮罩〉D1、D2, 經wsemi getDiag): 預設只於console輸出固定詞彙與安全摘要, 外部原錯誤只交opt.funLog(opt.logDetail為true時console輸出遮罩後之細節); 永不拋錯; 同上只交自有值; funLog給了而非函數者, 其警告與診斷皆改用console.warn
    let diag = getDiag({
        logDetail: rd('logDetail', false, isbol, 'a boolean', 'false'),
        funLog: rd('funLog', null, isfun, 'a function', 'null'),
    }, { safeKeys: ['step', 'attempt'] })

    //failed, 步驟失敗轉為固定訊息'<步驟> failed (錯誤類型[ 代碼])'(不含外來之原錯誤, 規則R23), 原錯誤只交診斷出口(label為固定詞彙, safe為step、attempt、errType、errCode); 已被逾時處置放棄之嘗試其結果不採用, 不輸出診斷; 類型與代碼取自err, 細節為cause(未給則為err)
    let failed = (c, step, err, cause = err) => {
        if (!c.cancelled) {
            diag(`w-html2png: ${step} failed`, { step, attempt: c.attempt, ...diag.brief(err) }, () => cause, 'warn')
        }
        return fixedErr(`${step} failed ${diag.brief(err, { format: 'text' })}`)
    }

    //toFixed, 本套件之固定詞彙錯誤原樣使用(啟動失敗者另把其原錯誤交診斷出口); 待轉錯誤(stepErr)以其步驟名與原錯誤轉為固定訊息; 其餘視為step之步驟失敗
    let toFixed = (c, step, err) => {
        if (isObj(err) && fixedSet.has(err)) {
            if (launchCauses.has(err)) {
                failed(c, 'launch browser', launchCauses.get(err))
            }
            return err
        }
        if (isObj(err) && stepMap.has(err)) {
            let info = stepMap.get(err)
            return failed(c, info.step, info.cause)
        }
        return failed(c, step, err)
    }

    //writeError
    let writeError = rd('writeError', false, isbol, 'a boolean', 'false')

    //g, 組合頁面html(單次掃描模板, 內容逐字填入)
    let g = buildHtml({
        html,
        stylesHead,
        scriptsHead,
        execJsHead,
        execJsPost,
    })

    //idpm
    let idpm = `${now2strp()}-${genID(6)}`

    //iCore
    let iCore = 0

    //fsErr, wsemi fs系函數結果物件之錯誤{ err, cause }, 成功為null: err為其error(代碼由wsemi定), 對外之類型與代碼及分支判定皆取之; cause為Node原錯誤(含路徑), 只供診斷出口之細節, 沒有者同err
    let fsErr = (r) => {
        let err = get(r, 'error')
        if (!err) {
            return null
        }
        return { err, cause: get(r, 'cause') || err }
    }

    //writeErrFile, 寫錯誤檔(含建立資料夾), 成功回傳null, 失敗回傳錯誤類型與代碼之固定詞彙'(錯誤類型[ 代碼])'(Node原錯誤含路徑, 只交診斷出口, 規則R23); 不拋錯, 不覆蓋原錯誤
    let writeErrFile = (fn, c) => {
        let bad = fsErr(fsWriteText(path.resolve(fdErr, fn), c))
        if (bad === null) {
            return null
        }
        diag('w-html2png: write error file failed', { step: 'write error file', ...diag.brief(bad.err) }, () => bad.cause, 'warn')
        return diag.brief(bad.err, { format: 'text' })
    }

    //removeHtml, 刪除funGetUrl場景之html暫存檔(只刪自建者), 失敗時原錯誤交診斷出口, 並依writeError寫錯誤檔(內容為固定詞彙, 規則R23), 不拋錯
    let removeHtml = (fpHtml, id) => {
        try {
            if (fsIsFile(fpHtml, { followLink: true })) {
                fs.unlinkSync(fpHtml)
            }
        }
        catch (err) {
            diag('w-html2png: delete html file failed', { step: 'delete html file', ...diag.brief(err) }, () => err, 'warn')
            if (writeError) {
                writeErrFile(`err_${id}_fpHtml.json`, `can not delete html[whweb_${id}.html] ${diag.brief(err, { format: 'text' })}`)
            }
        }
    }

    //newProgress, 建立一次嘗試之進度紀錄: step為進行中之步驟(逾時時據以回報卡在哪一步), page/token/release為已取得者(page於關閉成功後歸為null, 並記pageClosed), detach為等待使用端Promise期間之放開函數(見waitDetach), useBrowser為已開始取用瀏覽器, cancelled為已被逾時處置放棄(其進行中之步驟自行收尾)
    let newProgress = () => {
        return {
            attempt: 0,
            step: 'start',
            page: null,
            pageClosed: false,
            token: null,
            release: null,
            detach: null,
            fpHtml: null,
            useBrowser: false,
            cancelled: false,
        }
    }

    //setStep, 記錄進行中之步驟
    let setStep = (c, step) => {
        c.step = step
        if (trace) {
            trace('step', { attempt: c.attempt, step })
        }
    }

    //setPageClosed, 頁面已關閉成功: 逾時處置據以得知瀏覽器仍可回應(頁面層), 不再關閉同一頁面
    let setPageClosed = (c) => {
        c.page = null
        c.pageClosed = true
    }

    //checkCancelled, 已被逾時處置放棄之嘗試不再往下操作頁面(拋錯由exec之fun(page)攔截)
    let checkCancelled = (c) => {
        if (c.cancelled) {
            if (trace) {
                trace('cancelled', { attempt: c.attempt, step: c.step })
            }
            throw fixedErr('cancelled by timeout')
        }
    }

    //exec, 執行一次出圖, 回傳結果物件{ state, message, b64, needHeal, token }, 不拋錯
    let exec = async(c) => {

        //iCore
        iCore++

        //id
        let id = `${idpm}-${iCore}`

        //attempt
        c.attempt = iCore
        if (trace) {
            trace('attempt', { attempt: c.attempt, timeout })
        }

        let earrs = []
        let b64 = ''
        let fpHtml = null
        let needHeal = false
        let token = null

        //checkAborted, 本呼叫開始後已被WHtml2png.close()者記錄已中止並回傳true, 不再啟動或取用瀏覽器: 須於啟動或取用之前、全部回呼(含step事件)與等待之後判定(規則R12第5點)
        let checkAborted = () => {
            if (!strategy.isAborted(st)) {
                return false
            }
            earrs.push({
                anchor: 'WHtml2png.close()',
                err: 'aborted by WHtml2png.close()',
            })
            return true
        }

        try {

            //check, 已中止則不再寫檔與呼叫funGetUrl
            checkAborted()

            //url, 僅funGetUrl場景需寫html暫存檔, 否則直接以setContent灌入html字串
            let url = null
            if (size(earrs) === 0 && isfun(funGetUrl)) {

                //fsCreateFile, 排他建立(含建立資料夾), 不覆寫既有檔案; 寫入前即登記路徑, 使寫到一半失敗者亦由收尾刪除
                let bad = null
                try {
                    setStep(c, 'write html file for funGetUrl')
                    fpHtml = path.resolve(fdHtml, `whweb_${id}.html`)
                    c.fpHtml = fpHtml
                    bad = fsErr(fsCreateFile(fpHtml, g))
                    if (get(bad, 'err.code') === 'EEXIST') { //該檔本身已存在(wsemi只於此時給EEXIST, 上層資料夾之位置被檔案占用者為ENOTDIR): 非本次所建, 不刪除
                        fpHtml = null
                        c.fpHtml = null
                    }
                }
                catch (err) {
                    bad = { err, cause: err }
                }
                if (bad !== null) {
                    earrs.push({
                        anchor: 'write html file for funGetUrl',
                        err: failed(c, 'write html file for funGetUrl', bad.err, bad.cause), //Node原錯誤含路徑, 對外為固定訊息(規則R23)
                    })
                }

                //funGetUrl
                if (size(earrs) === 0) {
                    try {
                        setStep(c, 'funGetUrl')
                        url = funGetUrl(fpHtml)
                        if (ispm(url)) {
                            let w = waitDetach(url)
                            c.detach = w.detach //逾時即放開(url為null而續往下, 於取用瀏覽器前以cancelled結束)
                            url = await w.pm
                            c.detach = null
                        }

                        //check, null為不提供網址(改以setContent載入), 其餘須為非空字串; 不交給page.goto(), 使錯誤歸因於funGetUrl
                        if (url !== null && !isestr(url)) {
                            throw fixedErr('invalid return of opt.funGetUrl: must be a non-empty string or null')
                        }

                    }
                    catch (err) {
                        earrs.push({
                            anchor: 'funGetUrl(fpHtml)',
                            err: diag.err(err), //使用端之回調: 保留其訊息供使用端判讀, 遮罩憑證(dspec D2、D3)
                        })
                    }
                }

            }

            //page流程
            if (size(earrs) === 0) {

                //context, release, page為已取得者; pageOpen為已開頁而尚未進入關閉步驟者(其後流程拋錯時由finally補關); 取得瀏覽器後不論流程如何結束, 一律於finally釋放(規則R20第4點)
                let context = null
                let release = null
                let page = null
                let pageOpen = false
                try {

                    //acquire, 依strategy取得context與釋放函數; 等待funGetUrl期間或step事件之回呼內已被WHtml2png.close()者不再啟動瀏覽器
                    let aborted = checkAborted()
                    if (!aborted && !c.cancelled) {
                        setStep(c, 'strategy.acquire')
                        aborted = checkAborted()
                    }
                    if (aborted) {
                        context = null
                    }
                    else if (c.cancelled) {

                        //cancelled, 等待funGetUrl期間已逾時被放棄, 不再取得瀏覽器
                        earrs.push({
                            anchor: 'funGetUrl(fpHtml)',
                            err: 'cancelled by timeout',
                        })
                        if (trace) {
                            trace('cancelled', { attempt: c.attempt, step: 'funGetUrl' })
                        }

                    }
                    else {
                        try {
                            c.useBrowser = true
                            let ac = await strategy.acquire({
                                executablePath,
                                modeHeadless,
                                scale,
                                guard: timeout !== null,
                                trace,
                                onToken: (t) => {
                                    c.token = t
                                },
                                onRelease: (f) => {
                                    c.release = f

                                    //已逾時被放棄(逾時處置時瀏覽器尚在啟動, 無釋放函數可用)者, 瀏覽器一啟動完成即釋放, 不論其後取pid或建context是否卡住
                                    if (c.cancelled) {
                                        f().catch(() => {})
                                    }
                                },
                                onLibFail: (mod, err) => {

                                    //函式庫之本機檔案讀不到: 該頁改自CDN載入而不視為失敗, 只交診斷出口(規則R11、R23)
                                    if (!c.cancelled) {
                                        diag(`w-html2png: read local ${mod} failed, the page loads it from CDN`, { step: 'read local library', attempt: c.attempt, ...diag.brief(err) }, () => err, 'warn')
                                    }
                                },
                            })
                            context = ac.context
                            release = ac.release
                            token = ac.token
                            c.release = release
                            c.token = token

                            //cancelled, 取得期間已逾時被放棄, 取得之瀏覽器不再使用, 立即釋放(alive之世代已由逾時處置關閉)
                            if (c.cancelled) {
                                context = null
                                earrs.push({
                                    anchor: 'strategy.acquire',
                                    err: 'cancelled by timeout',
                                })
                                if (trace) {
                                    trace('cancelled', { attempt: c.attempt, step: 'strategy.acquire' })
                                }
                            }
                        }
                        catch (err) {
                            if (err && err.whGen) {
                                needHeal = true
                                token = err.whGen
                            }
                            earrs.push({
                                anchor: 'strategy.acquire',
                                err: toFixed(c, 'strategy.acquire', err), //建context等之原錯誤只交診斷出口, 啟動失敗之'[錯誤碼] 說明'與常駐瀏覽器已關閉為固定詞彙原樣使用(規則R23)
                            })
                        }
                    }

                    //page, 取得context後或step事件之回呼內已被WHtml2png.close()者不再開頁
                    if (context !== null) {
                        setStep(c, 'context.newPage()')
                        if (checkAborted()) {
                            context = null
                        }
                    }
                    if (context !== null) {
                        try {
                            page = await context.newPage()

                            //cancelled, 開頁期間已逾時被放棄, 不再出圖, 關閉該頁面(不等待, 免被已卡住之瀏覽器拖住收尾)
                            if (c.cancelled) {
                                page.close()
                                    .catch(() => {})
                                page = null
                                earrs.push({
                                    anchor: 'context.newPage()',
                                    err: 'cancelled by timeout',
                                })
                                if (trace) {
                                    trace('cancelled', { attempt: c.attempt, step: 'context.newPage()' })
                                }
                            }
                            else {
                                pageOpen = true
                                c.page = page
                                page.setDefaultNavigationTimeout(60 * 1000) //延長timeout
                            }
                        }
                        catch (err) {
                            needHeal = true //無法開頁屬瀏覽器層錯誤
                            earrs.push({
                                anchor: 'context.newPage()',
                                err: failed(c, 'context.newPage()', err),
                            })
                        }
                    }

                    //draw
                    if (page !== null) {

                        //pageerror, 須於載入前掛上; 頁面端錯誤屬使用端內容(規則R7), 保留其訊息並遮罩憑證(dspec D3)
                        let pageErrors = []
                        let pageErrorRaised = false
                        if (rejectOnPageError) {
                            page.on('pageerror', (e) => {
                                pageErrors.push(errToMsg(diag.err(e)))
                            })
                        }

                        //stPage, 追蹤load與網路活動, 須於載入前掛上
                        let stPage = trackPage(page)

                        try {

                            //setViewportSize, deviceScaleFactor已由context給定
                            setStep(c, 'page.setViewportSize()')
                            await page.setViewportSize({
                                width: Number(width),
                                height: Number(height),
                            })
                            checkCancelled(c)

                            //show page, networkidle代表500ms內無網路連線, 對應puppeteer之networkidle系列
                            if (url !== null) {
                                setStep(c, 'page.goto()')
                                await page.goto(url, {
                                    waitUntil: 'networkidle',
                                    timeout: 60 * 1000, //延長timeout
                                })
                            }
                            else {
                                setStep(c, 'page.setContent()')
                                await page.setContent(g, {
                                    waitUntil: 'networkidle',
                                    timeout: 60 * 1000, //延長timeout
                                })
                            }
                            checkCancelled(c)

                            //waitPageSettled, networkidle可能早於頁尾腳本與load, 須等頁面確實完成才可檢查頁面錯誤或截圖
                            setStep(c, 'waitPageSettled')
                            let settled = await waitPageSettled(page, stPage)
                            if (trace) {
                                trace('page-settled', { attempt: c.attempt, result: settled })
                            }
                            checkCancelled(c)

                            //check no-load, 給了rejectOnPageError者, 限時內未load(或頁面已關閉)之頁面無從確認頁面錯誤是否皆已收到, 視為該次失敗依retry重試(規則R18第3點); 未給者續往下出圖
                            if (rejectOnPageError && settled === 'no-load') {
                                throw fixedErr('waitPageSettled failed (no-load)')
                            }

                            //delay
                            if (isfun(funPageWait)) {
                                setStep(c, 'funPageWait')
                                await waitPageFun(page, funPageWait)
                                checkCancelled(c)
                            }

                            //check pageerror, 截圖前有頁面端例外則視為失敗
                            if (rejectOnPageError && pageErrors.length > 0) {
                                pageErrorRaised = true
                                throw fixedErr(`page error: ${pageErrors.join(' | ')}`)
                            }

                            //screenshot, 直接取Buffer, 不落地png暫存檔
                            setStep(c, 'page.screenshot()')
                            let buf = await page.screenshot({
                                timeout: 60 * 1000, //延長timeout
                            })

                            //b64
                            b64 = Buffer.from(buf).toString('base64')

                        }
                        catch (err) {

                            //各步驟失敗: 對外為固定訊息'<步驟> failed (錯誤類型[ 代碼])', Playwright原錯誤(可含呼叫紀錄、路徑、網址)只交診斷出口(規則R23); 已逾時被放棄者其結果不採用, 不輸出診斷
                            earrs.push({
                                anchor: 'fun(page)',
                                err: toFixed(c, c.step, err),
                            })

                            //載入/等待/截圖失敗時一併附上已收到之頁面端錯誤(原因保留)
                            if (rejectOnPageError && pageErrors.length > 0 && !pageErrorRaised) {
                                earrs.push({
                                    anchor: 'pageerror',
                                    err: `page error: ${pageErrors.join(' | ')}`,
                                })
                            }
                        }

                        //close, 進入關閉步驟即不再由finally補關(關閉失敗亦不重關); 關閉成功即登記, 使其後逾時者不重複關閉
                        try {
                            setStep(c, 'page.close()')
                            pageOpen = false
                            await page.close()
                            setPageClosed(c)
                        }
                        catch (err) {
                            earrs.push({
                                anchor: 'page.close()',
                                err: failed(c, 'page.close()', err),
                            })
                        }

                        //check, 瀏覽器已斷線屬瀏覽器層錯誤
                        try {
                            if (!context.browser().isConnected()) {
                                needHeal = true
                            }
                        }
                        catch (err) {}

                    }

                }
                finally {

                    //補關頁面, 開頁後流程拋錯(如掛事件失敗)而未進入關閉步驟者, 關閉失敗不回報(原錯誤已由exec回報)
                    if (pageOpen) {
                        pageOpen = false
                        await Promise.resolve()
                            .then(() => page.close())
                            .then(() => setPageClosed(c))
                            .catch(() => {})
                    }

                    //release, single模式關閉本次啟動之瀏覽器, alive模式釋放本呼叫對常駐context之使用(不關閉瀏覽器)
                    if (isfun(release)) {
                        try {
                            setStep(c, 'release()')
                            await release()
                        }
                        catch (err) {
                            earrs.push({
                                anchor: 'release()',
                                err: failed(c, 'release()', err),
                            })
                        }
                    }

                }

            }

        }
        catch (err) {
            earrs.push({
                anchor: 'exec',
                err: toFixed(c, 'exec', err),
            })
        }

        //delete fpHtml
        if (fpHtml !== null) {
            removeHtml(fpHtml, id)
        }

        //check
        if (size(earrs) > 0) {

            //cearrs
            let cearrs = ''
            each(earrs, (earr) => {
                cearrs += `${errToMsg(earr.err)} in ${earr.anchor}\n`
            })

            //writeErrFile, 寫檔失敗時附記於訊息, 不覆蓋原錯誤; 已被逾時處置放棄者, 錯誤檔由逾時處置寫入(同檔名), 此處不覆蓋
            if (writeError && !c.cancelled) {
                let e = writeErrFile(`err_${id}_all.json`, cearrs)
                if (e !== null) {
                    cearrs += `can not write error file ${e}\n`
                }
            }

            return {
                state: 'error',
                message: cearrs,
                needHeal,
                token,
            }
        }

        //check
        if (!isestr(b64)) {
            return {
                state: 'error',
                message: 'b64 is not an effective string',
                needHeal,
                token,
            }
        }

        return {
            state: 'success',
            b64,
        }
    }

    //notes, 逾時處置之瀏覽器處置結果對應之訊息(括號內), 未列者(含頁面層之'closed')不附註
    let notes = {
        'killed': 'browser force-killed',
        'no-pid': 'browser not killed, pid unknown',
        'unverified': 'browser not killed, connection state unknown',
        'failed': 'browser kill failed',
        'unconfirmed': 'browser kill not confirmed',
        'pending': 'browser will be closed after launch',
    }

    //execLimited, 限制一次出圖(每次嘗試)之允許時長(opt.timeout); 未給即直接執行exec, 流程與未支援前相同
    //逾時不等exec結束(其進行中之步驟於頁面或瀏覽器關閉後自行收尾, c.cancelled使其不再往下取用瀏覽器), 依卡住之層級處置, 無論是否再重試皆於此完成:
    //已開頁面且timeProbe內關得掉: 頁面層問題, 瀏覽器仍可回應, 不重啟(不牽連並發呼叫, 符合R12);
    //尚無頁面(取得瀏覽器或開頁卡住)或頁面關不掉: 瀏覽器層問題, 關閉本呼叫所用之瀏覽器(alive為本呼叫所用世代, 下次呼叫即啟動新世代; single為本呼叫專屬之瀏覽器), 主程序卡死時timeClose後確認歸屬再樹狀強制結束;
    //尚未取用瀏覽器(如funGetUrl卡住)之逾時不動瀏覽器
    let execLimited = async (c) => {

        //check
        if (timeout === null) {
            return exec(c)
        }

        //race
        let r = await raceLimit(() => exec(c), timeout, null)
        if (r !== null) {
            return r
        }

        //cancelled
        c.cancelled = true
        let step = c.step
        if (trace) {
            trace('timeout', { attempt: c.attempt, step, timeout })
        }

        //detach, 正在等待使用端之Promise(funGetUrl)者放開之: 該Promise可能永不完成, 不得因之保留本次嘗試(規則R17第7點)
        if (c.detach !== null) {
            c.detach()
        }

        //pageClosed, 關得掉頁面代表瀏覽器仍可回應, 屬頁面層問題; 逾時前已關閉成功者不再關閉
        //exec之關頁可能與逾時同時完成: 於關頁動作執行時與等待之後皆看c.pageClosed, 已由exec關閉者視為成功, 不牽連同一瀏覽器之其他呼叫(規則R17第4點)
        let pageClosed = c.pageClosed
        if (c.page !== null) {
            if (trace) {
                trace('page-close-start', { attempt: c.attempt })
            }
            pageClosed = await raceLimit(
                Promise.resolve().then(() => c.pageClosed || c.page.close()).then(() => true, () => false),
                timeProbe,
                false,
            ) || c.pageClosed
            if (trace) {
                trace('page-close', { attempt: c.attempt, closed: pageClosed })
            }
        }

        //browserLevel
        let browserLevel = c.useBrowser && !pageClosed

        //release, single模式為本呼叫專屬之瀏覽器, 不論層級皆釋放(與exec收尾共用同一次關閉); alive模式為釋放本呼叫對常駐context之使用(回傳null, 與exec收尾共用同一次)
        let outcome = null
        if (isfun(c.release)) {
            outcome = await Promise.resolve().then(() => c.release()).catch(() => 'failed')
        }

        //heal, alive模式之瀏覽器層問題關閉本呼叫所用之世代
        if (browserLevel && c.token !== null) {
            let o = await strategy.heal(c.token, trace)
            if (o !== null) {
                outcome = o
            }
        }

        //delete fpHtml, funGetUrl卡住時exec可能永不結束, 暫存檔由此刪除
        if (c.fpHtml !== null) {
            removeHtml(c.fpHtml, `${idpm}-${c.attempt}`)
        }

        //message
        let message = `timeout[${timeout}ms] in ${step}`
        let note = notes[outcome]
        if (!isestr(note) && browserLevel) {
            if (outcome === 'closed') {
                note = 'browser closed'
            }
            else if (outcome === 'gone') {
                note = 'browser disconnected'
            }
        }
        if (isestr(note)) {
            message += ` (${note})`
        }

        //writeErrFile
        if (writeError) {
            let e = writeErrFile(`err_${idpm}-${c.attempt}_all.json`, `${message}\n`)
            if (e !== null) {
                message += `\ncan not write error file ${e}`
            }
        }

        return {
            state: 'error',
            message,
            needHeal: false, //已於上處置
            token: null,
        }
    }

    //proc, 失敗時重試
    let errTemp = null
    let b64 = ''
    while (true) {

        //exec
        let r = await execLimited(newProgress())
            .catch((err) => {
                //exec已全攔截, 預期不會來到此處, 仍保守轉為錯誤結果; 對外為固定訊息, 原錯誤只交診斷出口(規則R23)
                diag('w-html2png: exec failed', { step: 'exec', ...diag.brief(err) }, () => err, 'warn')
                return {
                    state: 'error',
                    message: `exec failed ${diag.brief(err, { format: 'text' })}`,
                    needHeal: false,
                    token: null,
                }
            })

        //check, r.state='success'
        if (r.state === 'success') {
            b64 = r.b64
            break
        }

        //last, 若retry=3, 執行3次都失敗時iCore=3, 則不再重試; 本呼叫開始後已被WHtml2png.close()亦不再重試
        let last = iCore >= retry || strategy.isAborted(st)

        //retire, 只有瀏覽器層錯誤才作廢本呼叫所用之世代(alive), 不論是否再重試, 使其後之呼叫不取用故障之瀏覽器; 頁面層錯誤不影響瀏覽器
        let pmRetire = null
        if (r.needHeal) {
            pmRetire = strategy.retire(r.token, trace)
        }

        //check, 其餘由使用端之funRetry判定(未給即重試); 於作廢之後才詢問, 使回調內隨即再出圖者亦不取用故障之瀏覽器; 作廢之通知(browser-close-start)之回呼內可能呼叫WHtml2png.close(), 已中止者不詢問, 由下方以已中止結束
        if (last || (!strategy.isAborted(st) && isGiveUp(r.message))) {
            errTemp = r.message
            break
        }

        //wait, 重試者待關閉完成; 不再重試者不等待(瀏覽器關不掉時不拖住本呼叫之結果)
        await pmRetire

        //延遲再重試
        if (!strategy.isAborted(st)) {
            if (trace) {
                trace('retry', { attempt: iCore, wait: timeRetry })
            }
            await strategy.waitRetry(st)
        }

        //check, 等待關閉、事件回呼或等待重試期間已被WHtml2png.close()者不再重試, 保留本次之失敗原因並註明已中止
        if (strategy.isAborted(st)) {
            errTemp = `${r.message}${r.message.endsWith('\n') ? '' : '\n'}aborted by WHtml2png.close() in WHtml2png.close()\n`
            break
        }

    }

    //check
    if (errTemp !== null) {
        return Promise.reject(errToMsg(errTemp))
    }

    return b64
}


//coreAlive, 常駐模式: 出圖後瀏覽器留存供同行程後續呼叫重用, 含引用計數, 結束時重設閒置關閉排程
async function coreAlive(width, height, scale, html, rd, st) {
    refCount++
    try {
        let b64 = await core(width, height, scale, html, rd, st, aliveStrategy)
        return b64
    }
    finally {
        refCount--
        scheduleIdleClose()
    }
}


//coreSingle, 單次模式: 每次啟動新瀏覽器出圖後即關閉釋放, Node行程可自然結束
async function coreSingle(width, height, scale, html, rd, st) {
    let b64 = await core(width, height, scale, html, rd, st, singleStrategy)
    return b64
}


/**
 * 呼叫Chromium轉Html為png圖
 *
 * 提供兩種瀏覽器使用模式(opt.mode):
 * 'single'為每次呼叫啟動新瀏覽器, 出圖後即關閉釋放, Node行程可自然結束, 適合排程批次;
 * 'alive'為常駐瀏覽器, 第一次呼叫時啟動, 同行程後續呼叫重用故出圖較快, 閒置超過1小時自動關閉,
 * 批次腳本結束前可呼叫WHtml2png.close()主動關閉常駐瀏覽器, 使Node行程可立即退出: close前已開始之呼叫不再啟動瀏覽器或開頁, 亦不再重試, 等待重試中者立即結束(reject訊息保留該次之失敗原因, 其後另起一行'aborted by WHtml2png.close() in WHtml2png.close()');
 * 瀏覽器層錯誤(無法建立context、無法開頁、瀏覽器斷線)者, 不論是否再重試, 該常駐瀏覽器不再供新呼叫使用(下次呼叫啟動新瀏覽器), 使用中之其他呼叫不中斷, 待其全部結束才關閉; 頁面層錯誤不影響常駐瀏覽器與同時進行之其他呼叫;
 * alive模式之每個context(依scale即deviceScaleFactor建立)同時只供一個呼叫使用: 依序之呼叫重用同一個context, 同時之呼叫各用各的(其間不共用cookie與快取), 故出圖期間不受其他呼叫之頁面影響;
 * 用畢之context常駐供重用, 每個常駐瀏覽器各scale合計至多8個, 超過即關閉最久未用者(其仍有進行中之呼叫時, 待其結束才關閉, 不影響該呼叫); 網頁自行開啟之視窗於該次呼叫結束時隨其context關閉
 *
 * 未指定opt.executablePath時使用套件自帶之免安裝chrome(只支援Windows), 經WHtml2png.ensureBins(即src/ensureBins.mjs)取得檔案組chrome:
 * 首次調用時下載(約200MB, 或自鏡像W_BIN_MIRROR取得)portable.zip之8個分割, 組合、解出portable/App/Chrome-bin/後逐檔以bin/manifest.json之SHA-256與大小校驗, 整組放入快取(預設本套件根目錄之bin-cache/<組識別>/, 與當前工作路徑無關),
 * 之後自快取取得(每行程首次亦校驗, 一檔不符即整組重取); 安裝套件時不下載; 環境變數W_BIN_CACHE、W_BIN_MIRROR、W_BIN_OFFLINE見README〈外部執行檔〉;
 * 取得chrome永不寫入當前工作路徑(僅opt.fdHtml/opt.fdErr之預設為當前工作路徑下之./_convertTemp)
 *
 * opt各鍵於呼叫當下一次讀完, 其後改寫、刪除或加上鍵, 或改寫所給之陣列, 皆不影響該次呼叫
 *
 * opt各鍵之無效值處置(規則R24): opt只讀一般物件(原型為Object.prototype或null)之自有屬性; 一般之鍵(含onTrace、logDetail、funLog)給了而不屬其種類者視為未給、改用預設(opt.debug為true時警告一次, opt.funLog為函數者交之, 否則console.warn);
 * executablePath、fdHtml、fdErr屬執行檔路徑與寫入目標, 給了而無效即reject, 不改用其他值; opt非一般物件時讀此三鍵即reject'invalid opt: must be a readable object'
 *
 * 瀏覽器一律經自有套件w-playwright啟動(不直接依賴playwright/playwright-core; 安裝本套件即帶入w-playwright與其精確釘版之playwright-core):
 * 每次啟動之命令列恰一個--disable-features(Playwright預設清單＋AutofillAiWalletPrivatePasses), 因Windows上Chromium 153起每啟動一次即以錯誤密碼替目前使用者登入一次(10分鐘10次即鎖帳號), 停用該功能即不發生, 且Chromium對多個--disable-features只取最後一個;
 * 環境變數PWDEBUG(inspector模式)、SELENIUM_REMOTE_URL不支援(啟動即失敗), 啟動失敗時reject之字串為'[錯誤碼] 說明'(錯誤碼如E_LAUNCH、E_LAUNCH_TIMEOUT、E_LOGON_GUARD、E_ENV、E_PW_VERSION, 由w-playwright定義)
 *
 * 頁面模板預先載入lodash(全域_)與wsemi(全域w), 皆由本套件相依之本機檔案供應(不需網路), 可於execJsHead、execJsPost使用
 *
 * 內容皆逐字插入頁面(含$&、$'、$$等字樣): html置於div#pl內; execJsHead與execJsPost以inline之script插入, 內容不得含</script(不分大小寫, 其後為空白、/或>者皆會結束該段程式), 請寫成<\/script;
 * stylesHead與scriptsHead之網址以屬性值逸出(&<>"'`)後插入, 請給原始網址(勿先行HTML逸出);
 * 未給opt.funGetUrl時以setContent載入(about:blank), html內之本機檔案(file://)與相對路徑資源不會載入, 請改用data url或給opt.funGetUrl
 *
 * 載入後一律等待頁面確實完成才檢查頁面錯誤、執行opt.funPageWait與截圖: 先等load(同步腳本與load事件處理皆已執行), 再等靜止窗(自load與最後一次網路活動起500毫秒內無請求且進行中之請求皆已結束, 以頁面自身之計時器等待, 故load前所設且延遲不超過500毫秒之計時器必已執行); 窗外之非同步工作請用opt.funPageWait等待;
 * 等待上限60秒, 未達成不視為失敗而續往下(給了opt.rejectOnPageError為true而限時內未load者除外, 見該選項)
 *
 * 尺寸上限(不開放設定, 以本套件自帶chrome無頭實測, 見README〈尺寸上限〉): 寬100000、高65536、scale 1000、輸出之寬或高(寬或高×scale)500000、輸出像素(寬×高×scale²)100000000;
 * 超過即reject固定訊息(如'invalid width: must be at most 100000'), 不回顯所給之值, 不啟動瀏覽器
 *
 * @class
 * @param {Number} [width=700] 輸入圖片原始寬度數字，單位px，有效數字(數字或數字字串)四捨五入取整，須為1以上(即0.5以上)，非預期之輸入(非有效數字、取整後小於1)改用預設，取整後超過100000則reject'invalid width: must be at most 100000'，預設700
 * @param {Number} [height=400] 輸入圖片原始高度數字，單位px，有效數字(數字或數字字串)四捨五入取整，須為1以上(即0.5以上)，非預期之輸入(非有效數字、取整後小於1)改用預設，取整後超過65536則reject'invalid height: must be at most 65536'，預設400
 * @param {Number} [scale=3] 輸入欲將圖片放大比例數字，有效正數(數字或數字字串，可為小數)，非預期之輸入(非有效數字、小於等於0)改用預設，超過1000則reject'invalid scale: must be at most 1000'；另寬×scale或高×scale超過500000、寬×高×scale²超過100000000亦reject(訊息為'invalid width * scale: must be at most 500000'、'invalid height * scale: must be at most 500000'、'invalid width * height * scale^2: must be at most 100000000')，預設3
 * @param {String} html 輸入HTML字串，須為非空字串，否則reject'invalid html: must be a non-empty string'
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.mode='single'] 輸入瀏覽器使用模式字串，'single'代表每次呼叫啟閉瀏覽器，'alive'代表常駐瀏覽器供同行程重用，預設'single'
 * @param {String} [opt.executablePath=''] 輸入瀏覽器執行檔路徑字串，可指定本機安裝之Google Chrome(須自行安裝)或Playwright受管之Chromium(以w-playwright之ensureChromium({ kind: 'chromium' })取得，勿用npx playwright install)等(給予時不限作業系統；一律經w-playwright啟動並加入守門參數)，未給則使用套件自帶之免安裝chrome(只支援Windows，經ensureBins取得，快取無檔時自動下載或自鏡像取得)，給予時不取套件自帶之chrome；相對路徑以呼叫當下之工作目錄為準(其後切換工作目錄不影響該次)；給了而非字串即reject('invalid opt.executablePath: must be a string')，未給(undefined、null、空字串)才用自帶之chrome；注意alive模式之常駐瀏覽器由同行程第一次呼叫決定執行檔與modeHeadless，欲切換須先呼叫WHtml2png.close()，預設''
 * @param {Boolean|String} [opt.modeHeadless='new'] 輸入是否無頭，false代表顯示UI，其餘視為無頭，預設'new'
 * @param {Array} [opt.stylesHead=[]] 輸入引用css程式碼網址陣列，元素須為字串(另收有限數字與URL物件，前者轉為字串、後者取其href使用)，任一元素不屬者整個視為無效而改用預設，只有一個元素而為空字串者(即[''])亦視為無效，其餘空字串或只有空白之元素略過，預設[]
 * @param {Array} [opt.scriptsHead=[]] 輸入引用js程式碼網址陣列，元素規則同opt.stylesHead(['']亦視為無效)，預設[]
 * @param {String|Array} [opt.execJsHead=''] 輸入插入head內執行js程式碼字串或陣列，陣列之元素須為字串(另收有限數字，轉為字串使用)，任一元素不屬者整個視為無效而改用預設，陣列只有一個元素而為空字串者(即[''])亦視為無效，其餘空字串或只有空白者略過，預設''
 * @param {String|Array} [opt.execJsPost=''] 輸入於dom末插入執行js程式碼字串或陣列，規則同opt.execJsHead(['']亦視為無效)，預設''
 * @param {Function} [opt.funGetUrl=null] 輸入轉換goto所使用本機網址(fpHtml)成為url之函數，格式為(fpHtml)=>url，可回傳Promise；須回傳非空字串之網址，或回傳null代表不提供網址(改以setContent載入)，其餘回傳值視為該次失敗，訊息為'invalid return of opt.funGetUrl: must be a non-empty string or null in funGetUrl(fpHtml)'，預設null
 * @param {Function} [opt.funPageWait=null] 輸入前端瀏覽器內偵測等待完成之函數，於頁面內執行故可用window或document等，不可用其外之變數，每200毫秒執行一次，回傳真值則代表渲染完成可進行截圖；可為非同步函數(或回傳Promise)，以解析後之值判定，非真值(含沒有回傳值)則200毫秒後再執行，須回傳真值才算完成；拋錯或Promise被拒絕視為該次失敗；合計逾60秒視為該次失敗；產生器函數(function*、async function*)呼叫後不執行其內容，故視同給了非函數，改用預設；預設null
 * @param {Boolean} [opt.rejectOnPageError=false] 輸入頁面端發生未捕捉之例外(含未處理之Promise rejection)時是否視為失敗(依retry重試後reject，訊息含頁面錯誤)；為true時，載入後等待頁面完成之結果為限時內未load(onTrace之page-settled為'no-load')者亦視為該次失敗(無從確認頁面錯誤皆已收到)，訊息為'waitPageSettled failed (no-load)'，依retry重試；預設false(維持出圖，未load亦續往下)
 * @param {Integer} [opt.retry=3] 輸入總嘗試次數整數(含第一次)，1至4294967295之整數或其字串，非此者(含Infinity、十六進位字串)改用預設；每次失敗後等待5秒再試(alive模式之等待可由WHtml2png.close()立即結束)；不另設較低之上限，單次時長可用opt.timeout限制，預設3
 * @param {Function} [opt.funRetry=null] 輸入每次失敗後是否再試之判定函數，格式為(err, { attempt, retry })=>Boolean，err為該次之失敗訊息字串(同即刻結束時之reject，為固定訊息，不含外部原錯誤)，attempt為剛失敗者為第幾次嘗試(自1起)，retry為總嘗試次數；恰回傳false代表不再試，立即以該次之失敗reject；回傳其他值(含Promise)或拋錯皆視為繼續重試；同步呼叫，只於尚有剩餘次數時呼叫(最後一次失敗、出圖成功、已被WHtml2png.close()中止者不呼叫)；用於確定再試也不會成功之失敗(如頁面內容錯誤)；未給則用完opt.retry之次數，預設null
 * @param {Number} [opt.timeout=null] 輸入單次出圖(每次嘗試)之允許時長毫秒數，有效正數(數字或數字字串)且不超過2147483647，預設null；超過視為該次失敗並依retry重試，訊息開頭為`timeout[Nms] in 步驟`(步驟如waitPageSettled、funPageWait、context.newPage()、page.goto())，可據以判斷卡在哪一步。逾時後先限時5秒關閉該頁面：關得掉代表瀏覽器仍可回應，屬頁面層問題，不重啟瀏覽器，不牽連並發呼叫；尚無頁面(取得瀏覽器或開頁卡住)或關不掉屬瀏覽器層問題，關閉本呼叫所用之瀏覽器(alive為本呼叫所用之常駐瀏覽器，不論是否再重試，下次呼叫即啟動新瀏覽器；其他使用同一常駐瀏覽器之並發呼叫會失敗，由各自之retry接住)，關閉限時10秒，超過則確認該pid仍為本實例啟動之瀏覽器後樹狀強制結束(pid於啟動時經CDP取得，無法確認者不結束並於訊息註明)；funGetUrl卡住等尚未取用瀏覽器之逾時不動瀏覽器，其所回傳之Promise縱使永不完成，逾時後亦不保留該次之網頁內容與選項。每次嘗試最長約timeout加25秒(5秒關頁面、10秒關閉瀏覽器、5秒結束指令、5秒確認斷線)，整次呼叫最長約此值乘retry再加5秒乘(retry-1)；計時不含取得套件自帶chrome(ensureBins有其自身逾時)與重試前之等待。小數毫秒向上取整。未給或非預期之輸入(非有效正數、超過2147483647、非數字、讀取拋錯)視為未給，不限時，流程與未支援前相同。給了此選項之呼叫所用之常駐瀏覽器，其WHtml2png.close()與閒置自動關閉亦限時並可強制結束(其處置結果不回傳亦不通知)
 * @param {Function} [opt.onTrace=null] 輸入觀察回調函數，格式為(e)=>{}，e為凍結之事件物件{ type, ... }，於內部事件發生當下同步呼叫(供測試與診斷以事件而非等待時間同步)，其拋錯與回傳值皆忽略，預設null；type為'attempt'(開始一次嘗試，含attempt、timeout)、'step'(進入步驟，含attempt、step)、'page-settled'(載入後等待頁面完成之結果，含attempt、result為'settled'已靜止、'no-load'限時內未load或頁面已關閉、'busy'限時內未能靜止、'no-timer'頁面計時器未回應或'error'頁面內等待反覆失敗；後四者不視為失敗，續往下檢查與截圖，惟給了opt.rejectOnPageError為true時'no-load'視為該次失敗)、'timeout'(該次嘗試逾時，含attempt、step、timeout)、'page-close-start'(逾時後開始限時關閉頁面，含attempt)、'page-close'(逾時後關閉頁面之結果，含attempt、closed)、'browser-close-start'(開始限時關閉瀏覽器)、'browser-close'(限時關閉瀏覽器之結果，含closed)、'browser-kill'(強制結束之處置，含result為'killed'、'gone'、'no-pid'、'unverified'、'failed'或'unconfirmed'，及pid)、'cancelled'(已逾時之嘗試於其進行中之步驟成功返回後被放棄，含attempt、step；以錯誤返回者不通知；等待opt.funGetUrl所回傳之Promise者於逾時當下即放棄，不等其完成；此事件與逾時之嘗試其後的'step'可能在呼叫已reject之後才通知，最後一次嘗試因瀏覽器層錯誤而關閉瀏覽器之'browser-close'與'browser-kill'亦同)、'retry'(失敗後即將等待再試，含attempt、wait)、'context-evict'(alive模式之常駐context超過上限8而逐出最久未用者，含scale與busy，busy為true代表其仍有進行中之呼叫而待其結束才關閉；通知取用新scale而觸發逐出之呼叫)；'browser-kill'的result為'gone'時代表與瀏覽器之連線已斷而未結束行程，單次出圖成功後釋放瀏覽器失敗(如pid不明)不影響回傳圖片，僅經此事件可見
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數，給予時警告與診斷只交給它(不寫console)，依來源有兩種呼叫：opt.debug為true時之無效值警告為(msg, info)=>{}，msg為固定詞彙之訊息(如'[w-html2png] invalid opt.retry: must be …')，info為{ fn, reason, key }；步驟失敗之診斷為(label, safe, detail)=>{}，label為固定詞彙，safe為安全摘要(step、attempt、errType、errCode)，detail為外部原錯誤(經wsemi遮罩憑證與引號內路徑後之副本)；用於出圖各步驟之失敗(啟動瀏覽器、建立context、開頁、設定視窗大小、載入、funPageWait、截圖、關閉頁面、釋放瀏覽器、寫html暫存檔、寫錯誤檔、刪除html暫存檔，label為'w-html2png: <步驟> failed')，reject與錯誤檔皆為固定訊息'<步驟> failed (錯誤類型[ 代碼])'(如'page.screenshot() failed (Error)'、'context.newPage() failed (Error)'、'write html file for funGetUrl failed (Error ENOTDIR)')，代碼僅於原錯誤帶有系統或Node錯誤碼時附上，啟動瀏覽器失敗者(含啟動前即拒絕之E_ENV、E_PW_VERSION、E_LOGON_GUARD，其detail為w-playwright之該錯誤)之label為'w-html2png: launch browser failed'而reject仍為'[錯誤碼] 說明'，不含Playwright或Node之原錯誤(使用端之funGetUrl所拋之錯誤與頁面錯誤則保留其訊息並遮罩憑證)；另頁面函式庫(lodash、wsemi)之本機檔案讀不到時，該次改自CDN載入而不視為失敗，label為'w-html2png: read local <模組檔名> failed, the page loads it from CDN'；未給時console.warn只輸出label與safe，預設null
 * @param {Boolean} [opt.logDetail=false] 輸入未給opt.funLog時，是否於console以遮罩憑證後之細節(外部原錯誤)取代safe輸出之布林值，須為true才生效，預設false
 * @param {Boolean} [opt.writeError=false] 輸入是否輸出錯誤訊息至檔案布林值，預設false
 * @param {String} [opt.fdHtml='./_convertTemp'] 輸入臨時儲存繪圖用html檔之資料夾位置字串(相對路徑以呼叫當下之工作目錄為準，其後切換工作目錄不影響該次)，僅設定opt.funGetUrl時會產生html暫存檔；給了而無效即reject，不論本次是否寫入：非字串或空字串為'invalid opt.fdHtml: must be a non-empty string'，只有空白為'… must be a non-blank string'，含NUL字元為'… must not contain a NUL character'，其中一段只有空白(如'a/ /b')為'… must not contain a blank path segment'，Windows上其中一段為保留名(如con、NUL)或以點、空白結尾者為'… must not contain a name that is reserved on Windows or ends with a dot or space'、最末段以外之名稱含控制字元或<>:"|?*者為'… must not contain a parent folder name with control characters or <>:"|?*'，預設'./_convertTemp'
 * @param {String} [opt.fdErr='./_convertTemp'] 輸入臨時儲存錯誤檔之資料夾位置字串(相對路徑同opt.fdHtml，以呼叫當下之工作目錄為準)；給了而無效即reject，條件與訊息同opt.fdHtml，不論本次是否寫入，預設'./_convertTemp'
 * @param {Boolean} [opt.debug=false] 輸入是否於一般之鍵給了而無效時警告，須為true才生效，預設false
 * @returns {Promise} 回傳Promise，resolve為回傳base64圖片，reject為錯誤訊息字串(opt.executablePath、fdHtml、fdErr給了而無效時為'invalid opt.<鍵>: must be …'、opt非一般物件時為'invalid opt: must be a readable object'；opt.executablePath給了而非既有檔案時為'invalid opt.executablePath: must be an existing file'，不含所給之路徑；寬、高、scale超過尺寸上限時為'invalid <名稱>: must be at most <上限>'；出圖各步驟失敗時為'<步驟> failed (錯誤類型[ 代碼]) in <錨點>'(見opt.funLog)；取不到套件自帶之chrome時為'[錯誤碼] 說明'，錯誤碼如E_OFFLINE_MISSING、E_HASH_MISMATCH，離線缺檔為'[E_OFFLINE_MISSING] '加組名與固定說明，字串不帶路徑與sha256，放置位置請呼叫ensureBins()自其錯誤之err.missing[]取得；啟動瀏覽器失敗時訊息含'[錯誤碼] 說明'，錯誤碼如E_LAUNCH、E_LAUNCH_TIMEOUT、E_LOGON_GUARD)
 * @example
 * import fs from 'fs'
 * import WHtml2png from 'w-html2png'
 *
 * async function testa() {
 *
 *     let html = `
 * <div style="padding:10px; display:inline-block;">
 *     <div style="background-color: rgb(255, 255, 255); border-radius: 5px; width: 600px; box-shadow:0 3px 1px -2px rgba(0,0,0,.2), 0 2px 2px 0 rgba(0,0,0,.14), 0 1px 5px 0 rgba(0,0,0,.12);">
 *         <div style="padding: 20px; border-bottom: 1px solid rgb(221, 221, 221); background-color: rgb(250, 250, 250); border-radius: 5px 5px 0px 0px; display: flex; justify-content: flex-start; align-items: center;">
 *             <div>
 *                 <div style="font-size: 2rem;">Panel Title</div>
 *             </div>
 *         </div>
 *         <div style="border-radius: 0px;">
 *             <div style="padding: 20px;">
 *                 Here is a panel content, Morbi mattis ullamcorper velit. Donec orci lectus, aliquam ut, faucibus non, euismod id, nulla. In ut quam vitae odio lacinia tincidunt.
 *             </div>
 *         </div>
 *         <div style="padding: 20px; border-top: 1px solid rgb(221, 221, 221); background-color: rgb(250, 250, 250); border-radius: 0px 0px 5px 5px;">
 *             Here is a panel footer
 *         </div>
 *     </div>
 * </div>
 *     `
 *     let width = 620
 *     let height = 235
 *     let scale = 3
 *
 *     let b64 = await WHtml2png(width, height, scale, html)
 *     // console.log('b64', b64)
 *
 *     // fs.writeFileSync('./test-scla.b64', b64, 'utf8')
 *     fs.writeFileSync('./test-scla.png', b64, { encoding: 'base64' })
 *
 *     console.log('finish')
 * }
 * testa()
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 */
async function WHtml2png(width = 700, height = 400, scale = 3, html = '', opt = {}) {
    // console.log('WHtml2png', width, height, scale, opt)

    //st, 本次呼叫開始時之狀態: 關閉世代須先於讀取任何選項記下, 使選項之存取器或警告之回調內呼叫WHtml2png.close()者亦中止本次呼叫(規則R12第5點)
    let st = { epoch: closeEpoch }

    //rd, opt之讀取器, 整次呼叫共用(每鍵只取一次); keys使各鍵於此一次讀完(快照), 其後之await期間呼叫端改寫opt不影響本次呼叫
    let rd = getOptReader('w-html2png', opt, { keys: optKeys })

    //mode
    let mode = rd.enum('mode', 'single', ['single', 'alive'])

    //dispatch
    if (mode === 'alive') {
        return coreAlive(width, height, scale, html, rd, st)
            .catch((err) => {
                return Promise.reject(errToMsg(err))
            })
    }
    return coreSingle(width, height, scale, html, rd, st)
        .catch((err) => {
            return Promise.reject(errToMsg(err))
        })
}


//close, 主動關閉alive模式之常駐瀏覽器(含已作廢而尚未關閉完成者)並清除閒置計時器, 供批次腳本結束前呼叫使Node行程可立即退出; close前已開始之呼叫不再重試重啟瀏覽器, 等待重試中者立即以其失敗原因結束
WHtml2png.close = async () => {
    closeEpoch++
    clearTimeout(timerIdle)
    timerIdle = null
    for (let wake of wakes) {
        wake()
    }
    await Promise.all([gen, ...gensRetired].map((g) => closeGen(g)))
}


//ensureBins, 取得套件自帶之免安裝chrome(檔案組chrome), 供部署前預先取得或製作離線鏡像; 以靜態屬性提供, 不加具名匯出(維持UMD之default匯出形態)
WHtml2png.ensureBins = ensureBins


export default WHtml2png
