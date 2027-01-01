# w-html2png
A package for html to png by chromium.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-html2png.svg?style=flat)](https://npmjs.org/package/w-html2png) 
[![license](https://img.shields.io/npm/l/w-html2png.svg?style=flat)](https://npmjs.org/package/w-html2png) 
[![npm download](https://img.shields.io/npm/dt/w-html2png.svg)](https://npmjs.org/package/w-html2png) 
[![npm download](https://img.shields.io/npm/dm/w-html2png.svg)](https://npmjs.org/package/w-html2png) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-html2png.svg)](https://www.jsdelivr.com/package/npm/w-html2png)

## 定位
以無頭Chromium把HTML字串渲染成png圖片之工具

## 何時用 / 不適用
- 適用:Node 端把 HTML 字串(可另引用 css、js)渲染成 png(回傳 base64,畫面範圍為指定之寬高),例如卡片、版型、自繪圖表之批次出圖
- 適用:需常駐瀏覽器重用以連續出圖(`opt.mode: 'alive'`),或需限時(`opt.timeout`)與失敗重試
- 不適用:瀏覽器端(本套件為 Node 專用)
- 不適用:Highcharts 設定轉圖請用 w-hc2png;只需啟動或安裝瀏覽器請用 w-playwright

## API 一覽
<!-- wpt:api:start files=WHtml2png.mjs,ensureBins.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WHtml2png | [width], [height], [scale], html, [opt], [opt.mode], [opt.executablePath], [opt.modeHeadless], [opt.stylesHead], [opt.scriptsHead], [opt.execJsHead], [opt.execJsPost], [opt.funGetUrl], [opt.funPageWait], [opt.rejectOnPageError], [opt.retry], [opt.funRetry], [opt.timeout], [opt.onTrace], [opt.funLog], [opt.logDetail], [opt.writeError], [opt.fdHtml], [opt.fdErr], [opt.debug] | 呼叫Chromium轉Html為png圖 |
| ensureBins | [opt] | 取得本套件之外部執行檔: 檔案組chrome(免安裝chrome之portable/App/Chrome-bin/, 107檔) |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-html2png
```

- 安裝即帶入自有套件 `w-playwright`(及其精確釘版之 `playwright-core`;`w-playwright` 1.0.15 釘 1.65.2);本套件不直接依賴 `playwright`／`playwright-core`,使用端不需另裝.瀏覽器一律經 `w-playwright` 啟動,見 [瀏覽器之啟動](#瀏覽器之啟動w-playwright).
- 預設之瀏覽器為本套件自帶之免安裝 Chrome(Windows),首次調用時經 `WHtml2png.ensureBins()` 取得,見 [外部執行檔](#外部執行檔);不需 `npx playwright install`.

#### Example for function:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-html2png/blob/master/scla.mjs)]
```alias
import fs from 'fs'
import WHtml2png from 'w-html2png'

async function testa() {

    let html = `
<div style="padding:10px; display:inline-block;">
    <div style="background-color: rgb(255, 255, 255); border-radius: 5px; width: 600px; box-shadow:0 3px 1px -2px rgba(0,0,0,.2), 0 2px 2px 0 rgba(0,0,0,.14), 0 1px 5px 0 rgba(0,0,0,.12);">
        <div style="padding: 20px; border-bottom: 1px solid rgb(221, 221, 221); background-color: rgb(250, 250, 250); border-radius: 5px 5px 0px 0px; display: flex; justify-content: flex-start; align-items: center;">
            <div>
                <div style="font-size: 2rem;">Panel Title</div>
            </div>
        </div>
        <div style="border-radius: 0px;">
            <div style="padding: 20px;">
                Here is a panel content, Morbi mattis ullamcorper velit. Donec orci lectus, aliquam ut, faucibus non, euismod id, nulla. In ut quam vitae odio lacinia tincidunt.
            </div>
        </div>
        <div style="padding: 20px; border-top: 1px solid rgb(221, 221, 221); background-color: rgb(250, 250, 250); border-radius: 0px 0px 5px 5px;">
            Here is a panel footer
        </div>
    </div>
</div>
    `
    let width = 620
    let height = 235
    let scale = 3

    let b64 = await WHtml2png(width, height, scale, html)
    // console.log('b64', b64)

    fs.writeFileSync('./test-scla.png', b64, { encoding: 'base64' })

    console.log('finish')
}
testa()
    .catch((err) => {
        console.log(err)
    })

```

### Notes
- **Platform**: the bundled portable Chrome is Windows only. On other platforms give `opt.executablePath` (a local Google Chrome you install yourself, or a Playwright-managed Chromium obtained by `w-playwright`'s `ensureChromium({ kind: 'chromium' })`; see [瀏覽器之啟動](#瀏覽器之啟動w-playwright)).
- **Launch**: every browser is launched through `w-playwright`, which always adds exactly one `--disable-features=<Playwright defaults>,AutofillAiWalletPrivatePasses` to the command line (on Windows, Chromium 153+ otherwise logs on the current user with a wrong password at every launch and locks the account after 10 launches in 10 minutes). Launch failures reject with `[E_LAUNCH] ...`-style strings; see [瀏覽器之啟動](#瀏覽器之啟動w-playwright).
- **Where Chrome lives**: without `opt.executablePath`, Chrome is obtained by `WHtml2png.ensureBins()` (see [外部執行檔](#外部執行檔)) and cached in `<w-html2png package>/bin-cache/`, independent of the current working directory; obtaining Chrome never writes to the working directory (only `opt.fdHtml`/`opt.fdErr`, used with `opt.funGetUrl`/`opt.writeError`, default to `./_convertTemp`). With `opt.executablePath` the bundled Chrome is not obtained at all.
- **Page globals**: the page preloads lodash (`_`) and wsemi (`w`) from the installed packages, so no network is needed for them. If one of these local files cannot be read, that page loads it from the CDN instead: this is not a failure, and a diagnostic `w-html2png: read local <file> failed, the page loads it from CDN` goes to `opt.funLog(label, safe, detail)` (without it, `console.warn`). The file is read again for the next render.
- **Content is inserted verbatim** (including `$&`, `$'`, `$$`). `execJsHead`/`execJsPost` are inline scripts and must not contain `</script` (case-insensitive; followed by whitespace, `/` or `>` it ends the script); write `<\/script` instead. URLs in `stylesHead`/`scriptsHead` are escaped as attribute values (`& < > " ' `` ` ``), so give the raw URL (not an HTML-escaped one); quotes and angle brackets are allowed.
- **Local files**: without `opt.funGetUrl` the page is loaded by `setContent` (about:blank), so `file://` and relative paths in the html are not loaded. Use data URLs or give `opt.funGetUrl`.
- **Options**: `opt` must be a plain object (prototype `Object.prototype` or `null`) and only its own properties are read; `undefined`/`null` mean "not given". All options are read once, at the call; changing `opt` or a given array afterwards does not affect that call. An ordinary option given with a value of the wrong kind is treated as not given and uses its default (for `stylesHead`, `scriptsHead`, `execJsHead`, `execJsPost`, an array whose only element is empty, such as `['']`, `[null]` or `[{}]`, counts as the wrong kind, and so does an array with any element that is not a string, a finite number or, for the two URL lists, a `URL` object; among valid elements, empty and whitespace-only strings are skipped). With `opt.debug: true` a fixed warning is emitted once, to `opt.funLog(message, { fn, reason, key })` if given, else `console.warn`; it never contains the value. This includes `opt.onTrace`, `opt.logDetail` and `opt.funLog`; a given `opt.funLog` that is not a function is reported by `console.warn`. `opt.retry` must be an integer from 1 to 4294967295 (number or numeric string) and otherwise is 3; no lower upper limit is imposed, bound each attempt with `opt.timeout`. `opt.funRetry(err, { attempt, retry })` decides after each failed attempt whether to try again: return exactly `false` to reject at once with that failure (e.g. for a page whose content is wrong and will stay wrong); any other return value (including a promise) or a throw keeps retrying. `err` is the same message string the call would reject with, and it is not called after the last attempt. `opt.executablePath`, `opt.fdHtml` and `opt.fdErr` (executable path and write targets) are different: a given invalid value rejects instead of being replaced, with `invalid opt.<key>: must be a string` (`executablePath`) or `must be a non-empty string` / `must be a non-blank string` / `must not contain a NUL character` / `must not contain a blank path segment` (e.g. `a/ /b`) / on Windows `must not contain a name that is reserved on Windows or ends with a dot or space` (e.g. `con`, `out.`) or `must not contain a parent folder name with control characters or <>:"|?*` (any folder name but the last, e.g. `a<b/c`) (`fdHtml`, `fdErr`, checked even when nothing would be written), and a non-plain `opt` rejects `invalid opt: must be a readable object`. Relative paths in these three options (and the default `./_convertTemp`) are resolved against the working directory at the call; a later `process.chdir()` does not affect that call.
- **Errors**: rejections are always message strings. An `html` that is not a non-empty string rejects with `invalid html: must be a non-empty string`. Set `opt.rejectOnPageError: true` to reject when the page throws, and also when the page does not reach `load` within 60 seconds (`waitPageSettled failed (no-load)`, retried per `opt.retry`); without it both cases keep returning the image. A given `opt.executablePath` that is not an existing file rejects with `invalid opt.executablePath: must be an existing file` (the path is not echoed). A failed step rejects with the fixed line `<step> failed (<error type>) in <where>`, with a system or Node error code appended only when the error carries one (e.g. `(Error ECONNRESET)`); the steps are `launch browser` (label only: a launch failure keeps rejecting with the `[E_LAUNCH] ...`-style string), `browser.newContext()`, `context.newPage()`, `page.setViewportSize()`, `page.goto()`, `page.setContent()`, `funPageWait`, `page.screenshot()`, `page.close()`, `release()` and `write html file for funGetUrl`. The original error (it may carry Playwright's call log, file paths or URLs) goes only to `opt.funLog(label, safe, detail)` (credentials masked; without `opt.funLog`, `console.warn` prints only the label and the safe summary for every failed step, and with `opt.logDetail: true` it prints the label and the masked detail instead). Errors thrown by `opt.funGetUrl` and page errors keep their own message (credentials masked). `opt.funGetUrl` must return (or resolve to) a non-empty string, or `null` to load the html by `setContent`; anything else rejects with `invalid return of opt.funGetUrl: must be a non-empty string or null`.
- **Size arguments**: `width`, `height` (default 700, 400) are rounded to integers and must be at least 1 (i.e. ≥ 0.5); `scale` (default 3) must be a positive number. Unexpected values (non-numbers, `NaN`, `Infinity`, values that round below 1, `scale` ≤ 0) fall back to the defaults instead of rejecting. Finite values above the size limits (`width` 100000, `height` 65536, `scale` 1000, output width or height `width * scale`, `height * scale` 500000, output pixels `width * height * scale^2` 100000000) reject before any browser is started, with a fixed message that does not echo the value (e.g. `invalid width: must be at most 100000`); see [尺寸上限](#尺寸上限).
- **Page completion**: the page errors check and the screenshot wait for the page to finish, independent of machine load; see [頁面完成之判定](#頁面完成之判定).
- **alive mode**: call `WHtml2png.close()` before a batch script ends so Node can exit. Calls started before it no longer launch a browser, open a page or retry; one that is waiting to retry ends at once, and its message keeps the original error followed by the line `aborted by WHtml2png.close() in WHtml2png.close()`. After a browser-level error (no context or page can be created, or the browser disconnected) the resident browser is no longer given to new calls, whether or not the failing call retries; other calls still using it are not interrupted, and it is closed when they finish. Each context of the resident browser serves one call at a time, so a call is never affected by the pages of other calls: sequential calls with the same `scale` (deviceScaleFactor) reuse one context, simultaneous calls each get their own (cookies and cache are not shared between them). At most 8 contexts are kept in total; beyond that the least recently used one is closed (if a call is still using it, it is closed after that call finishes, so in-flight calls are not affected). Windows opened by the page itself are closed with their context when the call ends. `opt.onTrace` reports each eviction as a `context-evict` event.
- **Time limit**: give `opt.timeout` (milliseconds per attempt) to bound a stuck render; see [單次出圖之允許時長](#單次出圖之允許時長optimeout). Without it nothing changes.

## 用法
前置條件:未給 `opt.executablePath` 時,首次出圖取得套件自帶之免安裝 Chrome(下載約 200MB,只支援 Windows),可先呼叫 `WHtml2png.ensureBins()`,見〈外部執行檔〉.

```js
import fs from 'fs'
import WHtml2png from 'w-html2png'

async function test() {

    let html = '<div style="padding:10px; display:inline-block; font-size:2rem;">Panel Title</div>'
    let b64 = await WHtml2png(300, 100, 2, html)

    fs.writeFileSync('./panel.png', b64, { encoding: 'base64' })

}
test()
    .catch((err) => {
        console.log(err)
    })
```

## 瀏覽器之啟動(w-playwright)

本套件之 single 與 alive 兩模式皆只有一個啟動點,一律呼叫自有套件 `w-playwright` 之 `launchChromium`(不直接呼叫 `playwright`／`playwright-core`).本套件給之啟動參數不變(`--lang=en-US`、`--no-sandbox`、`--disable-gpu` 等,無頭與否依 `opt.modeHeadless`,啟動時限 60 秒),`w-playwright` 於其後加上守門參數:

| 項目 | 內容 |
|---|---|
| 守門參數 | 每次啟動之命令列**恰一個** `--disable-features`,為傳給 Playwright 之 `args` 之最後一個元素(Playwright 其後只再附加 `--user-data-dir`、`--remote-debugging-pipe` 等非功能開關),內容為 Playwright 預設停用之功能＋`AutofillAiWalletPrivatePasses`;Playwright 自帶之那一串以 `ignoreDefaultArgs` 去掉 |
| 原因 | Windows 上 Chromium 153 起(Google Chrome、Edge、完整 Chromium),每啟動一個新的瀏覽器根行程,即以錯誤密碼替目前之使用者登入一次(錯誤密碼次數 +1),本機原則 10 分鐘內 10 次即鎖住帳號;停用 `AutofillAiWalletPrivatePasses` 即不發生.Chromium 對多個 `--disable-features` 只取最後一個,故須合併為一串 |
| 自帶之 Chrome 138 | 早於 153,實測經本套件啟動錯誤密碼次數不增加;仍一律加入守門參數(`opt.executablePath` 可指向任何 Chromium 系瀏覽器) |
| 不支援之環境變數 | `PWDEBUG`(inspector 模式)、`SELENIUM_REMOTE_URL`:會使守門失效,啟動即失敗(`[E_ENV] ...`) |
| 執行期登入守門(選用) | 環境變數 `W_PLAYWRIGHT_LOGON_GUARD=1` 時,每次啟動前(Windows 本機帳號)讀目前使用者之錯誤密碼次數,≥1、已鎖或讀不到即拒絕啟動(`[E_LOGON_GUARD] ...`);同一行程之啟動依序進行(single 模式之並發呼叫各自排隊啟動),讀取與排隊之時間不在本套件之 60 秒啟動時限內,需要整體時限者給 `opt.timeout`(其計時涵蓋取得瀏覽器;逾時落在排隊或讀取期間時,該瀏覽器於啟動完成後關閉).預設關,細節見 `w-playwright` 之 README |

- **安裝與取得瀏覽器**:
  - 預設(未給 `opt.executablePath`):本套件自帶之免安裝 Chrome,經 `WHtml2png.ensureBins()` 取得(見 [外部執行檔](#外部執行檔);離線以 `W_BIN_MIRROR`、`W_BIN_OFFLINE`).
  - 本機安裝之 Google Chrome:須自行安裝 Google Chrome,以 `opt.executablePath` 指定其 `chrome.exe`(可用 `w-playwright` 之 `findSystemChrome()` 查其位置,只判檔案存在).
  - Playwright 受管之 Chromium:以 `w-playwright` 之 `await wpw.ensureChromium({ kind: 'chromium' })` 取得,**不要用 `npx playwright install`**(依賴樹中他版被提升時會下載到不同版本).`w-playwright` 為本套件之相依,使用端呼叫前須能解析到與本套件相同之那一份(使用端自行 `npm i w-playwright` 時取與本套件 `package.json` 相同之版本範圍,並以 `npm ls w-playwright` 確認全樹只有一份;各版之 `playwright-core` 為精確釘版,版本不同即可能下載到另一個瀏覽器版本);離線時於可連網之機器取得後,把 Playwright 之瀏覽器資料夾(Windows 預設 `%LOCALAPPDATA%\ms-playwright`)複製至目標機,並以環境變數 `PLAYWRIGHT_BROWSERS_PATH` 指向之(須在載入本套件前設定).其執行檔路徑由使用端自行指定於 `opt.executablePath`.
- **啟動失敗之訊息**:reject 之字串含 `[錯誤碼] 說明`,錯誤碼由 `w-playwright` 定義,如 `[E_LAUNCH] browser launch failed`、`[E_LAUNCH_TIMEOUT] browser launch timed out`、`[E_LOGON_GUARD] ...`、`[E_ENV] ...`、`[E_PW_VERSION] ...`;不含 Playwright 之原錯誤(其呼叫紀錄含完整命令列與設定檔路徑);原錯誤只交給 `opt.funLog`(標籤 `w-html2png: launch browser failed`,遮罩後),未給時 `console.warn` 只印標籤與安全摘要.啟動前即拒絕者(`E_ENV`、`E_PW_VERSION`、`E_LOGON_GUARD`)亦同,其細節為 `w-playwright` 之該錯誤;每次失敗恰一則.
- 依賴樹之 `playwright-core` 若被換成其他版本(如 overrides),`w-playwright` 拒絕啟動(`[E_PW_VERSION] ...`).

## 頁面完成之判定

載入(`page.goto`/`page.setContent` 之 `networkidle`)返回後,檢查頁面錯誤(`opt.rejectOnPageError`)、`opt.funPageWait` 與截圖之前,一律再等頁面確實完成:

| 順序 | 等待 | 保證 |
|---|---|---|
| 1 | 頁面 `load` | 解析完成,同步腳本(含 `execJsHead`、`execJsPost`)與 `load` 事件處理皆已執行;其間之頁面錯誤已收到,其繪製已反映於截圖 |
| 2 | 靜止窗:自 `load` 與最後一次網路活動起 500 毫秒內無請求,進行中之請求皆已結束;以頁面自身之計時器等待 | `load` 前所設、延遲不超過 500 毫秒之計時器已執行(不論機器多忙);其間或 `load` 事件處理所發之請求已結束;未處理之 Promise rejection 已回報 |

- 為何需要:`networkidle` 只是瀏覽器外之 500 毫秒計時器,與頁面執行進度無關.頁面解析或執行腳本耗時超過 500 毫秒(機器負載高、腳本大、同步運算)時,它會早於頁尾腳本與 `load` 到達;修正前此時即檢查頁面錯誤並截圖,會漏掉頁面錯誤或拿到空白、未完成之圖.
- 耗時:每次出圖約多 `load` 與最後一次請求結束之間的時間(一般數十至數百毫秒);`load` 早於最後一次網路活動者不增加.
- 窗外之非同步工作(延遲超過 500 毫秒之計時器、窗結束後才發之請求)不在此保證內,請用 `opt.funPageWait` 等待其完成訊號;等待期間發生之頁面錯誤同樣於截圖前檢查.
- `opt.funPageWait` 於頁面內每 200 毫秒執行一次,回傳真值即為完成;可為非同步函數(或回傳 Promise),以解析後之值判定,沒有回傳值或回傳非真值者 200 毫秒後再執行;拋錯或 Promise 被拒絕視為該次失敗;合計逾 60 秒視為該次失敗.產生器函數(`function*`、`async function*`)呼叫後不執行其內容,不能用於判定,視同給了非函數:不使用,`opt.debug` 為 `true` 時警告.
- 等待上限 60 秒.限時內未 `load`(如 `document.open()` 後未 `document.close()`)、請求持續進行中、頁內計時器不回應(主執行緒卡住,或頁面把 `setTimeout` 換掉而不再呼叫回呼)時不視為失敗,續往下檢查與截圖,結果可由 `opt.onTrace` 之 `page-settled` 事件得知;這類頁面每次出圖最多多等 60 秒.
- 例外:給了 `opt.rejectOnPageError: true` 而限時內未 `load`(`page-settled` 之結果為 `'no-load'`)者,無從確認頁面錯誤皆已收到,視為該次失敗(`waitPageSettled failed (no-load) in fun(page)`),依 `opt.retry` 重試,仍未 `load` 即 reject;請求持續進行中、計時器不回應者不在此例.未給或為 `false` 時照上段續往下出圖.

## 尺寸上限

`width`、`height`、`scale` 取整(或改用預設)後,依下表次序檢查,超過即 reject;檢查先於取得與啟動瀏覽器,訊息為固定詞彙,不回顯所給之值.上限為模組常數,不開放選項.

| 次序 | 檢查 | 上限 | 超過時之訊息 | 依據(本套件自帶 Chrome 138 無頭實測,single 與 alive 相同) |
|---|---|---|---|---|
| 1 | `width`(css px) | 100000 | `invalid width: must be at most 100000` | 寬 1e6 可出圖(約 2 秒),1e7 截圖失敗;取可行者之 1/10 |
| 2 | `height`(css px) | 65536 | `invalid height: must be at most 65536` | 耗時隨高度急增:1e5 約 7 秒、2e5 約 54 秒(近載入之 60 秒時限)、3e5 起載入或設定 viewport 卡至逾時;取 2e5 之約 1/3(約 2.5 秒) |
| 3 | `scale` | 1000 | `invalid scale: must be at most 1000` | 1×1 之頁面 scale 1e4 可出圖,1e5 截圖失敗;取可行者之 1/10 |
| 4 | `width * scale`(輸出圖寬,px) | 500000 | `invalid width * scale: must be at most 500000` | 輸出寬 1e6 可出圖,2e6 截圖回傳空資料;取 1/2 |
| 5 | `height * scale`(輸出圖高,px) | 500000 | `invalid height * scale: must be at most 500000` | 輸出高 5e5 可出圖;與寬同值 |
| 6 | `width * height * scale^2`(輸出像素數) | 100000000 | `invalid width * height * scale^2: must be at most 100000000` | 2.68e8 可出圖(約 16 秒,記憶體約 5 GB),1e8 約 4~5 秒(約 1.5 GB);每像素皆異色之最壞內容 base64 約 4 字元/像素,1e8 之字串約 4e8 字元,低於 Node 字串長度上限之 3/4 |

- 上限內之有限值皆可出圖:100000×1×1、1×65536×1、1×1×1000、100000×1×5、1×50000×10、10000×10000×1(寬×高×scale)於 single 與 alive 實測皆 1~6 秒出圖.實際耗時與記憶體依頁面內容與機器而異,接近像素上限之輸出需數 GB 記憶體.
- 非數字、`NaN`、`Infinity`、取整後小於 1 等非預期值照舊改用預設(見 Notes),不受本節影響.

## 單次出圖之允許時長(opt.timeout)

出圖時若 Chrome 卡住(例如 renderer 或主程序被暫停、頁內等待永不完成),預設沒有整體時限:`context.newPage()`、`page.close()`、`browser.close()` 不會逾時,卡住時 `opt.retry` 也不會起作用.給 `opt.timeout` 可限制每次嘗試之時長:

```js
let b64 = await WHtml2png(620, 235, 3, html, { mode: 'alive', retry: 3, timeout: 30000 })
```

| 項目 | 內容 |
|---|---|
| `opt.timeout` | 每次嘗試(含取得瀏覽器、開頁、載入、`funPageWait`、截圖、關閉)之允許時長,毫秒;有效正數(數字或數字字串),不超過 2147483647 |
| 未給或非預期之輸入 | `undefined`、`null`、`'10s'`、`0`、負數、`Infinity`、`NaN`、物件、布林、超過 2147483647 者皆視為未給:不限時,流程與未支援前相同(不多一次 CDP 查詢、`WHtml2png.close()` 與閒置關閉不限時) |
| 逾時 | 該次嘗試失敗,依 `retry` 重試(重試前仍等待 5 秒,alive 模式可由 `WHtml2png.close()` 立即結束);訊息開頭為 `timeout[Nms] in <步驟>`,步驟如 `funGetUrl`、`strategy.acquire`、`context.newPage()`、`page.goto()`、`page.setContent()`、`waitPageSettled`、`funPageWait`、`page.screenshot()`、`page.close()`、`release()`,可據以判斷卡在哪一步 |
| 頁面層 | 已開頁面且限時 5 秒內關得掉:瀏覽器仍可回應,不重啟,不牽連 alive 模式並發中之其他呼叫 |
| 瀏覽器層 | 尚無頁面(啟動瀏覽器或開頁卡住)或頁面關不掉:關閉本呼叫所用之瀏覽器(alive 為本呼叫所用之常駐瀏覽器;不論是否還有重試,下次呼叫即啟動新瀏覽器;同用該常駐瀏覽器之並發呼叫會失敗,由其各自之 `retry` 接住;single 為本呼叫專屬之瀏覽器).訊息註記處置結果,如 `(browser closed)`、`(browser disconnected)`(與瀏覽器之連線已斷,不再結束行程) |
| 強制結束 | 關閉限時 10 秒;主程序卡死時 `browser.close()` 不會返回,超過即確認該 pid 仍是本實例啟動之瀏覽器後,以 `wsemi` 之 `execProcessKillPid` 樹狀結束(Windows 為 `taskkill /T /F`).pid 於啟動時經 CDP(`SystemInfo.getProcessInfo`)自該瀏覽器自身之連線取得(卡死後 CDP 已不回應);**無法確認歸屬(pid 未取得、瀏覽器已斷線、連線狀態不明)時不殺**,並於訊息註記,如 `(browser not killed, pid unknown)` |
| 尚未取用瀏覽器 | `funGetUrl` 卡住等逾時不動瀏覽器,只刪除暫存之 html;`funGetUrl` 所回傳之 Promise 縱使永不完成,逾時後亦不再保留該次之網頁內容與選項 |
| 整次上限 | 每次嘗試最長約 `timeout` + 25 秒(5 秒關頁面、10 秒關瀏覽器、5 秒結束指令、5 秒確認斷線);整次呼叫約此值乘 `retry`,再加 5 秒乘 `retry - 1`.計時不含取得套件自帶 Chrome(`ensureBins` 有其自身逾時)與重試前之等待;小數毫秒向上取整 |

- `opt.retry` 預設 3 次:renderer 全被暫停時,第一次嘗試通常關得掉頁面(不重啟),第二次才卡在 `context.newPage()` 而重啟瀏覽器,故要救回同一張圖至少需 `retry: 3`.
- 給了 `opt.timeout` 之呼叫所用之常駐瀏覽器,其 `WHtml2png.close()` 與閒置(1 小時)自動關閉亦限時 10 秒並可強制結束;從未有呼叫給過 `opt.timeout` 之瀏覽器維持原行為(不限時等待關閉).
- 逾時之嘗試不被等待:其進行中之步驟於頁面或瀏覽器關閉後自行結束,不再取用瀏覽器或出圖.
- 逾時前啟動中之 Chrome(尚無瀏覽器可關)不等待啟動:啟動完成後於背景關閉;`timeout` 應涵蓋最壞之啟動與開頁時間,過短者每次嘗試都會關閉(alive 為重啟)瀏覽器,牽連並發呼叫.
- 單次出圖成功後釋放瀏覽器失敗(如 pid 不明而關不掉)不影響回傳之圖,僅經 `opt.onTrace` 之 `browser-kill` 事件可見;`WHtml2png.close()`/閒置關閉之處置結果不回傳亦不通知(無法確認歸屬而未結束者,行程可能殘留).
- 本套件只處置本實例啟動之瀏覽器;是否回收其他殘留行程(Node 被強制終止後遺留之 Chrome 行程樹等)仍由使用端負責.
- `opt.onTrace`:選用之觀察回調 `(e) => {}`,`e` 為凍結之事件物件 `{ type, ... }`,於內部事件發生當下同步呼叫(拋錯與回傳值皆忽略),供測試與診斷以事件而非等待時間同步;事件 `type` 見 JSDoc.未給時行為與效能不變.

## 外部執行檔

本套件未給 `opt.executablePath` 時使用自帶之免安裝 Chrome(只支援 Windows),不含於 npm 包(npm 包內 `bin/` 只有清單 `manifest.json`):

| 檔案組 | 內容 | 來源 |
|---|---|---|
| `chrome` | Chrome 138.0.7204.97 免安裝版之 `portable/App/Chrome-bin/`(107 檔,約 421 MB;啟動其中之 `portable/App/Chrome-bin/138.0.7204.97/chrome.exe`) | 本套件 GitHub repo 之 `bin/chrome/portable.zip.001`~`008`(釘選提交;組合後約 198 MB 之 zip) |

- 首次調用 `WHtml2png`(未給 `opt.executablePath`)時自動下載(或預先呼叫 `WHtml2png.ensureBins()`):取得 8 個分割,各自校驗後組合、校驗,再解出 `portable/App/Chrome-bin/` 之 107 檔,逐檔以 `bin/manifest.json` 所載之 SHA-256 與大小校驗後,整組放入 `<套件根>/bin-cache/<組識別>/`;之後自快取取得(每個行程首次亦校驗,組內任一檔不符即整組重取).安裝時不下載(無 `postinstall`).
- 下載網址釘在清單所載之 GitHub 提交(`https://raw.githubusercontent.com/yuda-lyu/w-html2png/<提交>/bin/chrome/portable.zip.00N`),不使用分支名;任何來源取得之檔皆以清單校驗,不符即不用.
- 給了 `opt.executablePath`(本機 Chrome 或 Playwright 託管之 Chromium)即不取本檔案組.
- 環境變數:
  - `W_BIN_CACHE=<資料夾>`:快取改放 `<資料夾>/w-html2png/<組識別>/`(套件所在之 `node_modules` 唯讀時使用,多套件可共用同一資料夾).
  - 升版:未設 `W_BIN_CACHE` 時快取在套件資料夾內(`bin-cache/`),升版後隨舊版移除,須重新下載,不得連網者無法出圖.升版前先設 `W_BIN_CACHE` 指到套件外之資料夾並取得一次(`WHtml2png.ensureBins()`),快取即不受升版影響.
  - `W_BIN_MIRROR=<資料夾或 http(s) 網址>`:內網鏡像,先找鏡像再連 GitHub;可放整組 `<鏡像>/w-html2png/<組識別>/<組內路徑>`(以 `W_BIN_CACHE` 製成者即是),或各分割 `<鏡像>/w-html2png/<sha256>/portable.zip.00N`.鏡像之檔同樣以清單校驗,不符即不用.
  - `W_BIN_OFFLINE=1`:不連 GitHub,只用快取與鏡像(鏡像為網址時仍會連到該鏡像);缺檔時錯誤(`E_OFFLINE_MISSING`)之訊息只列缺哪個組(`chrome`)與準備方法(不含路徑與 sha256);全組各檔(路徑、sha256、大小)、組資料夾應放之完整路徑與各分割可放之鏡像路徑見該錯誤之 `err.missing[]`.
- 離線部署:
  1. 在可連網之電腦設 `W_BIN_CACHE=<空資料夾>`,呼叫 `WHtml2png.ensureBins()` 一次(或出圖一次).
  2. 把該資料夾整個帶到內網電腦,設 `W_BIN_MIRROR=<該資料夾>`(全離線時另設 `W_BIN_OFFLINE=1`).
- 預先取得(部署前或建置時):

```js
import WHtml2png from 'w-html2png'

let bins = await WHtml2png.ensureBins() // { chrome: '<組資料夾之絕對路徑>' }
let fpExe = bins.bundles.chrome.files['portable/App/Chrome-bin/138.0.7204.97/chrome.exe'] // 組內各檔之絕對路徑
```

- 同一函數亦可深層匯入 `w-html2png/src/ensureBins.mjs`.取不到時 `ensureBins` reject 帶 `code` 之 Error(`E_OFFLINE_MISSING`、`E_HASH_MISMATCH`、`E_SIZE_MISMATCH`、`E_HTTP`、`E_NETWORK`、`E_TIMEOUT`、`E_EXTRACT`、`E_MANIFEST` 等,由 wsemi 之 `fsEnsureBins` 統一);`WHtml2png` 維持 reject 字串,內容為 `[錯誤碼] 說明`;離線缺檔之字串(`[E_OFFLINE_MISSING] chrome: missing from the cache and the mirror while offline; …`)只含組名與固定說明,**不含路徑與 sha256**(字串無結構欄位).
- 離線缺檔時之放置位置:`ensureBins()` 之 Error 其 `code` 為 `E_OFFLINE_MISSING` 時,`err.missing[]` 載明 `name`(`chrome`)、`cachePath`(組資料夾應放入快取之完整路徑)、`mirrorPath`(有設鏡像時應放入鏡像之組資料夾完整路徑,否則為 `null`),及 `bundle.files[]` 逐檔之 `path`、`sha256`、`size`、`missing`、`cachePath`、`mirrorPath`(整組須備妥)與 `bundle.archives[].parts[]` 各分割之 `name`、`sha256`、`size`、`mirrorPath`;**請自 `cachePath`／`mirrorPath` 讀取**.`WHtml2png()` 收到 `[E_OFFLINE_MISSING]` 字串時,於同環境呼叫 `WHtml2png.ensureBins()` 即得.

```js
import WHtml2png from 'w-html2png'

//W_BIN_OFFLINE=1 且快取與鏡像皆無 chrome 組時
try {
    await WHtml2png.ensureBins()
}
catch (err) {
    if (err.code === 'E_OFFLINE_MISSING') {
        console.log(err.missing)
        // => [ { name: 'chrome', cachePath: 'D:\\xxx\\…\\<組識別>', mirrorPath: null, bundle: { id: '<組識別>', files: [ { path: 'portable/App/Chrome-bin/…', sha256: '…', size: …, missing: true, cachePath: '…', mirrorPath: null }, … ], archives: [ … ] }, … } ]
    }
}
```

- 解壓使用 Windows 內建之 `tar.exe`(`%SystemRoot%\System32\tar.exe`).

## Breaking changes

本版不保留舊版相容(程式碼品質優先,破壞性變更由下游連帶修正):

晚於 1.0.140:

- `opt.funGetUrl` 拋出之值不是 `Error` 或字串時,reject 之字串帶出較多內容:一般物件與陣列為其 JSON(憑證已遮罩),原為 `[object Object]` 或以逗號相接之文字;訊息為空而有 `cause` 之錯誤為 `cause` 之訊息,原為空白.拋出 `null`、`undefined`、`NaN`,或錯誤沒有任何訊息者為 `unknown error`,原為 `null`、`undefined`、`NaN` 或空白.`Error` 與字串之訊息不變.
- reject 之字串去除全部終端控制碼(含清除列、移動游標、超連結);原只去除色碼.
- `opt.funPageWait` 無效時之警告(`opt.debug` 為 `true`)一律為 `must be a function that is not a generator function`;`node:vm` 等他領域所建之產生器函數亦不使用.

晚於 1.0.139,至 1.0.140:

- `html` 不是非空字串時 reject `invalid html: must be a non-empty string`;原為 `html is not an effective string`.比對該字串者請改.
- 離線而取不到套件自帶之 Chrome 時,reject 之字串為 `[E_OFFLINE_MISSING] chrome: missing from the cache and the mirror while offline; for offline preparation call ensureBins() and read err.missing[] (cachePath, mirrorPath) to get where to put it`;原為 `[E_OFFLINE_MISSING] offline: chrome is not in the cache or the mirror; …`.下載失敗者(`E_HTTP`、`E_NETWORK`、`E_TIMEOUT`、`E_HASH_MISMATCH` 等)之說明為一行,原因、建議與附註以空白相隔;原為多行.錯誤碼、文字與其他取得失敗之字串不變.
- `opt.funPageWait` 為產生器函數(`function*`、`async function*`)時視同給了非函數:不使用,`opt.debug` 為 `true` 時警告.請改用一般函數或非同步函數.
- `opt.executablePath`、`opt.fdHtml`、`opt.fdErr` 之相對路徑(含預設之 `./_convertTemp`)以呼叫當下之工作目錄為準;原以實際使用時之工作目錄為準.呼叫後不切換工作目錄者不變.
- 頁面函式庫(lodash、wsemi)之本機檔案讀不到而改自 CDN 載入時,每次嘗試各檔通知一則,標籤為 `w-html2png: read local <檔名> failed, the page loads it from CDN`:交給 `opt.funLog`,未給時為 `console.warn`;原為每個行程只以 `console.error` 印一次.下一次出圖會重讀該檔.
- alive 模式於 `opt` 之存取器,或選項警告之 `opt.funLog` 回呼內呼叫 `WHtml2png.close()` 時,該次呼叫亦中止(`aborted by WHtml2png.close() in WHtml2png.close()`);於 `opt.onTrace` 之 `browser-close-start` 回呼內呼叫者,同一瀏覽器只關閉一次,已中止者不再詢問 `opt.funRetry`.
- alive 模式於 `opt.timeout` 到期之當下該次之頁面已關閉完成者,不關閉該常駐瀏覽器,同時進行之其他呼叫不受影響.

晚於 1.0.138,至 1.0.139:

- `opt.fdHtml`、`opt.fdErr` 指向既有之檔案時,訊息與診斷之代碼為 `ENOTDIR`(如 `write html file for funGetUrl failed (Error ENOTDIR)`、`can not write error file (Error ENOTDIR)`);原為 `EEXIST`.比對該代碼者請改.`EEXIST` 只表示要寫之 html 暫存檔本身已存在.
- `stylesHead`、`scriptsHead` 之 `URL` 物件以其 `href` 插入;原為字串化之結果.只有覆寫 `toString` 或 `href` 之物件結果不同.
- `opt.debug` 為 `true` 時,`opt.onTrace`、`opt.logDetail`、`opt.funLog` 給了而型別不對者各警告一次(同其餘各鍵);`opt.funLog` 本身不是函數者以 `console.warn` 警告.未給 `opt.debug` 者不變.
- 啟動前即被拒絕之啟動失敗(`E_ENV`、`E_PW_VERSION`、`E_LOGON_GUARD`)亦記錄一則,標籤為 `w-html2png: launch browser failed`:交給 `opt.funLog`,未給時為 `console.warn`;原不記錄.reject 之字串不變.
- 於 Windows,`opt.fdHtml`、`opt.fdErr` 之上層資料夾名稱含控制字元或 `<>:"|?*` 時,於入口即 reject `invalid opt.<鍵>: must not contain a parent folder name with control characters or <>:"|?*`(`wsemi` 1.9.132 起之判定);原於寫入時才失敗.

晚於 1.0.137,至 1.0.138:

- 同時出圖時偶爾得到重複拼貼之圖,已修正.alive 模式同時進行之呼叫改為各用各的 context,其間不再共用 cookie 與快取;依序之呼叫照舊重用同一個 context.
- `opt.funPageWait` 給非同步函數(或回傳 Promise)者,以解析後之值判定是否完成;原為 Promise 一落定即視為完成,不看其值.函數沒有回傳值者原可出圖,現須回傳真值,否則 60 秒後以 `funPageWait failed (Error)` 失敗.同步函數照舊以真值為完成,只有兩處不同:回傳真值後頁面隨即導覽者,改於新文件重新等待;回傳 BigInt 者恆視為未完成,請改回傳布林值.
- 啟動瀏覽器失敗之原錯誤交給 `opt.funLog`(標籤 `w-html2png: launch browser failed`);未給 `opt.funLog` 時多一則 `console.warn`,只含標籤與安全摘要.reject 之字串不變.
- 新增 `opt.funRetry`:每次失敗後由呼叫端判定是否再試.未給者不變.

晚於 1.0.135,至 1.0.137:

- `stylesHead`、`scriptsHead`、`execJsHead`、`execJsPost` 之陣列含任一不是字串或有限數字之元素(前二者另收 `URL` 物件)時,整個鍵視為無效而改用 `[]`;原為字串化後插入(如 `href="undefined"`),或以原始之 `TypeError` 訊息 reject.空字串與只有空白之元素略過,不再產生 `href=""`、`src=""`.
- `opt.funGetUrl` 回傳非空字串與 `null` 以外之值時,以 `invalid return of opt.funGetUrl: must be a non-empty string or null in funGetUrl(fpHtml)` 失敗,不啟動瀏覽器;原為啟動瀏覽器後以 `page.goto()` 之錯誤失敗.
- `opt.fdHtml`、`opt.fdErr` 於 Windows 上其中一段為保留名(如 `con`、`NUL`)或以點、空白結尾時 reject;原會建立其他程式無法開啟或刪除之資料夾.
- alive 模式之瀏覽器層錯誤,不論是否還有重試次數,該常駐瀏覽器皆不再供其後之呼叫使用;原於最後一次嘗試失敗時沿用.重試時亦不再中斷正在使用同一瀏覽器之其他呼叫.
- `WHtml2png.close()` 使等待重試中之呼叫立即 reject,訊息於原錯誤後多一行 `aborted by WHtml2png.close() in WHtml2png.close()`;原等滿 5 秒,且只留中止之訊息.於 `opt.onTrace` 回呼內呼叫者,該次呼叫亦不再啟動瀏覽器或開頁.
- `opt` 於呼叫當下一次讀完,其後改寫 `opt` 或所給之陣列不影響該次呼叫;原於取得套件自帶之 Chrome 後才讀 `retry`、`timeout`、`onTrace`、`logDetail`、`funLog`、`writeError`.

1.0.135 以前:

- `opt.executablePath` 給了而非字串(如數字、布林、物件、陣列)時 reject `invalid opt.executablePath: must be a string`,不再改用套件自帶之 Chrome;`undefined`、`null`、`''` 仍代表未給.
- `opt.fdHtml`、`opt.fdErr` 給了而非非空白字串(或含 NUL 字元)時 reject(如 `invalid opt.fdHtml: must be a non-empty string`),不再改用 `./_convertTemp`;本次是否寫入皆檢查.
- `opt` 非一般物件(類別實例、陣列等)時 reject `invalid opt: must be a readable object`;`opt` 之各鍵(含 `onTrace`、`funLog`、`logDetail`)只讀其自有屬性,繼承自原型者視為未給.
- `opt.retry` 之 `Infinity`、`'Infinity'`、`'1e999'`、`'0x10'` 等(含超過 4294967295 者)改用預設 3,不再無限重試或解讀十六進位字串.
- `stylesHead`、`scriptsHead` 之網址改以屬性值逸出,請給原始網址(先行寫成 `&amp;` 者會被原樣傳給瀏覽器);不再有「不得含雙引號」之限制.
- 強制結束卡住之瀏覽器時,結束指令(`taskkill`)超過 5 秒即被終止(原為放著續跑).
- 瀏覽器改經自有套件 `w-playwright` 啟動:相依移除 `playwright-core`、加入 `w-playwright`(其相依為精確版之 `playwright-core`,`w-playwright` 1.0.15 為 1.65.2;依賴樹之 `playwright-core` 為他版時拒絕啟動).
- 啟動參數於本套件既有參數之後多一串 `--disable-features=<Playwright 預設>,AutofillAiWalletPrivatePasses`(恰一串;原 Playwright 自帶之一串去掉,停用之功能為其超集).自帶之 Chrome 138 出圖不受影響.
- 啟動失敗之訊息改為 `w-playwright` 之固定詞彙並帶錯誤碼(如 `[E_LAUNCH] browser launch failed`),不再含 Playwright 之原錯誤(含執行檔路徑與呼叫紀錄).
- 環境變數 `PWDEBUG`(inspector 模式)或 `SELENIUM_REMOTE_URL` 有值時啟動即失敗(`[E_ENV] ...`);`W_PLAYWRIGHT_LOGON_GUARD=1` 時每次啟動前讀錯誤密碼次數(見 [瀏覽器之啟動](#瀏覽器之啟動w-playwright)).
- 套件自帶之 Chrome 改經 `WHtml2png.ensureBins()`(wsemi `fsEnsureBins`)取得,快取位置由 `<套件根>/chrome/<chrome版本>/portable/` 改為 `<套件根>/bin-cache/<組識別>/portable/App/Chrome-bin/`(或 `W_BIN_CACHE`);只取 `Chrome-bin/`,不再含 portable 之啟動器 `GoogleChromePortable.exe` 與 `App/AppInfo`、`App/DefaultData`.舊位置之 Chrome 不再使用,可自行刪除.
- 移除舊位置之唯讀查找:`<套件根>/chrome/portable/`、`<cwd>/chrome/portable/`、`<cwd>/node_modules/w-html2png/chrome/portable/`.
- 移除環境變數 `W_HTML2PNG_CHROME_DIR`(改用 `W_BIN_CACHE`)與 `W_HTML2PNG_SKIP_DOWNLOAD`(安裝時已不下載,無需略過).
- 移除 `postinstall`(`scripts/install.mjs`):安裝時不下載,首次調用時才取得.
- 移除深層匯入點 `w-html2png/src/autoDownloadFiles.mjs`(原回傳 `{ fpExe }`)及其 `getChromeLayout`、`ensureChrome`,與 `src/downloadFiles.mjs`、`src/chromeManifest.mjs`、`src/fileLock.mjs`.改用 `ensureBins()`,chrome.exe 之路徑見上節之 `bins.bundles.chrome.files[...]`.
- repo 主幹移除 `chrome/portable.zip.001`~`008` 與 `chrome/ver.txt`(分割改在 `bin/chrome/`).1.0.53 以前之版本於執行時自主幹之 `chrome/` 下載,新環境首次使用時會得到 HTTP 404 而無法取得 Chrome(已有 Chrome 之安裝不受影響),請升版;1.0.54~1.0.56 釘在舊提交,不受影響.
- 取不到套件自帶之 Chrome 時,reject 之字串改為 `[錯誤碼] 說明`(如 `[E_OFFLINE_MISSING] ...`).
- 相依移除 `w-zip`(解壓改由 `fsEnsureBins` 以系統 `tar.exe` 進行).
- `width`、`height`、`scale` 之非預期輸入(非數字、`NaN`、`Infinity`、取整後小於 1 之寬高、`scale` ≤ 0)不再 reject,改用預設 700、400、3;移除訊息 `width is not a number`、`width <= 0`、`height is not a number`、`height <= 0`、`scale is not a number`、`scale <= 0`.
- 給了而非既有檔案之 `opt.executablePath`,reject 之字串由 `invalid opt.executablePath[<路徑>]` 改為固定之 `invalid opt.executablePath: must be an existing file`(不回顯路徑).
- 截圖失敗之 reject 不再含 Playwright 之原錯誤訊息,改為固定之 `page.screenshot() failed (<錯誤類型>[ <代碼>])`;原錯誤只交給 `opt.funLog`(遮罩後;未給時 `console.warn` 只印標籤與安全摘要).
- alive 模式之常駐瀏覽器每個 `scale` 一個 context,至多 8 個,逾者關閉最久未用者(使用中者待該次呼叫結束才關).
- `width`、`height`、`scale` 新增上限(見 [尺寸上限](#尺寸上限)):超過者 reject 固定訊息(如 `invalid width: must be at most 100000`),不再交給瀏覽器而得 Playwright 之原錯誤或卡至逾時.
- 截圖以外之步驟失敗(`browser.newContext()`、`context.newPage()`、`page.setViewportSize()`、`page.goto()`、`page.setContent()`、`funPageWait`、`page.close()`、`release()`、寫 `funGetUrl` 之 html 暫存檔)之 reject 亦不再含原錯誤訊息,改為固定之 `<步驟> failed (<錯誤類型>[ <代碼>])`;原錯誤只交給 `opt.funLog`.未給 `opt.funLog` 時,每個失敗之步驟皆以 `console.warn` 印出標籤與安全摘要.寫錯誤檔(`opt.writeError`)或刪除 html 暫存檔失敗之附記同樣只含錯誤類型與代碼.
- `opt.rejectOnPageError: true` 時,限時內未 `load` 之頁面視為該次失敗(`waitPageSettled failed (no-load)`),依 `opt.retry` 重試後 reject;未給者不變.

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-html2png/WHtml2png.html).
