# 規則帳本:頁面之組成、載入與輸入參數

本檔自 `rulebook.md` 抽出(2026-12-12 h2p1105,只搬移,節號與標題不變);帳本之說明與各檔索引見 `rulebook.md`。

## 規則

### R1 組 html:單次掃描模板,填值不得被二次解讀
- 程式須長成:組頁面 html 只在 `src/buildHtml.mjs`(單一擁有者);模板只掃一次,替換值以函式回傳(不解讀 `$&`、`$'`、`` $` ``、`$$`),已填入之內容不再被掃描(內容中出現 `{cExecJsPost}` 等字樣不被當佔位字樣)。
- 盤點:Grep `\.replace\('\{c` 於 `src/` 須 0 筆;Grep `buildHtml` 於 `src/` 只在 `buildHtml.mjs`(定義)與 `WHtml2png.mjs`(唯一呼叫)。
- 已知限制(文件化,D-9):execJsHead/execJsPost 為 inline `<script>`,內容不得含 `</script`(不分大小寫;其後為空白、`/` 或 `>` 者即結束該程式)或 `<!--` 接 `<script`;字串內改寫為 `<\/script`。以真 chrome 實測:`</SCRIPT>`、`</script >`、`</script/` 皆提早結束,`</scriptx>`、`</ script>` 不會。
- stylesHead/scriptsHead 之網址先照字串化(URL 物件取其網址)再以 wsemi `htmlEncode(v, { onlySymbols: true })` 逸出 `& < > " ' `` ` `` 六字元後置於屬性值(2026-12-19 hp1365 起,原「不得含 `"`」之限制解除;已先行 HTML 逸出之網址會被再次逸出,使用端給原始網址)。
- 測試:`test/unit-buildHtml.test.mjs`(5 位置 × 12 字樣 = 60 格;網址欄比對逸出後之值)、`test/unit-optRead.test.mjs`(含雙引號與標籤字元之網址不跳出屬性)、`test/unit-render.test.mjs`(真 Chrome 頁內自檢:`html` 與 `execJs*` 逐字;含雙引號之網址於真瀏覽器內還原並載入)。

### R7 頁面端失敗可被呼叫端得知(D-1:P1)
- `opt.rejectOnPageError`(預設 false):監聽 `pageerror`,截圖前有錯即視為該次失敗(訊息含全部頁內錯誤),依 `retry` 重試。預設行為不變。檢查之時點須於頁面完成之後(R18),否則晚於 `networkidle` 之頁面錯誤會漏判。
- 測試:`test/unit-pageError.test.mjs`、`test/unit-pageSettle.test.mjs`、`test/unit-pageSettleFake.test.mjs`。

### R11 頁面注入之函式庫以本機供應(D-3:C3)
- 模板網址:lodash 為 `https://cdn.jsdelivr.net/npm/lodash/lodash.min.js`;自有套件 wsemi 為 `https://yuda-lyu.github.io/wsemi/dist/wsemi.umd.js`(2026-11-02 依 dspec〈自有套件之瀏覽器端取用與gh-pages〉規則 2 自 jsDelivr `/npm/` 改指 gh-pages),以 `context.route` 由本機 `lodash/lodash.min.js`(相依 `lodash`)與 `wsemi/dist/wsemi.umd.js` 供應;各檔讀成一次即快取,讀取失敗者不快取,下一次出圖再讀(2026-12-31 hz2055)。
- 本機檔案先自本套件根解析(`src/pkgRoot.mjs`,被打包進他套件時仍可得),再自模組位置解析;解析不到或讀取失敗時不攔截該網址(該頁自 CDN 載入),不得使出圖失敗;經診斷出口(R23)通知該次呼叫,標籤 `w-html2png: read local <檔名> failed, the page loads it from CDN`、步驟 `read local library`,原錯誤只在細節。alive 之 context 有缺者用畢即關閉、不再重用(`ctxsPartial`),否則該 context 其後之出圖一直自 CDN 載入。
- 盤點:Grep `routeLibs\(` 於 `src/` 之呼叫 1 筆(`newContext`);Grep `console\.` 於 `src/libRoutes.mjs` 須 0 筆。
- 測試:`test/unit-cdnLibs.test.mjs`(頁內 `_.VERSION` 等於已安裝之 lodash 版本、`w` 可用)、`test/unit-libRoutes.test.mjs`(假瀏覽器,9 案:第一次讀不到而下一次再讀、持續讀不到、供應之內容與已安裝之檔案相同、有缺之 context 不重用、未給 `funLog`、解析不到、已逾時被放棄者不通知)。

### R18 頁面完成之判定:載入返回不代表頁面完成,檢查頁面錯誤與截圖前須等 `load` 與靜止窗(2026-11-03 h2p236)
- 根因:playwright 之 `networkidle` 是 Node 端 500ms 計時器(`node_modules/playwright-core/lib/coreBundle.js` `_startNetworkIdleTimer`:無進行中請求即起算),與 `load` 及頁面執行進度無關;模板之 `wsemi.umd.js`(1.37MB)下載完成後,解析與執行期間沒有網路活動,此後才輪到 body 與頁尾腳本,耗時超過 500ms(負載高、腳本大、同步運算)時 `goto`/`setContent` 早於頁尾腳本返回。
- 規則(單一擁有者 `src/WHtml2png.mjs` 之 `waitPageSettled`、`trackPage`;於 `exec` 之載入步驟與 `funPageWait` 之間呼叫):
  1. **load**:`page.waitForLoadState('load')`。解析完成,同步腳本與 `load` 事件處理已執行。順序保證:`Runtime.exceptionThrown` 與 `Page.lifecycleEvent` 同屬主框架之 CDP session,依序送達;playwright 依序轉發(server `addPageError` → 同一 dispatcher 連線之 `pageError`、`loadstate`),故 `load` 送達用戶端時,其前之頁面錯誤必已收到。
  2. **靜止窗**:進行中之請求清空後,以 `page.evaluate` 內 `setTimeout` 等到「自 `load` 與最後一次網路活動起 `timeSettle`(500ms)」;窗內有新活動則再開一窗。保證:頁面計時器依到期時間排序,本計時器到期時刻 ≥ `tActive` + 500ms,故 `load` 前所設、延遲 ≤ 500ms 之計時器必先執行,不受主執行緒壅塞影響;已過窗長亦往返頁面一次(1ms),使已排入之回報(未處理之 rejection 於下一個工作才回報)先處理;`evaluate` 之回應與頁面錯誤同 session 依序送達。追蹤以公開事件 `request`、`requestfinished`、`requestfailed`。
  3. **不因等待本身失敗**:上限 `timeSettleMax`(60 秒);限時內未 load、持續有請求、頁內計時器不回應、頁內等待反覆失敗(5 次,涵蓋頁面持續導覽)皆續往下,結果經 `onTrace` 之 `page-settled` 事件可見(`settled`、`no-load`、`busy`、`no-timer`、`error`)。各等待之時長至少 1 毫秒(`Math.max(left(), 1)`;Grep `left\(\)` 於 `src/` 4 筆,3 處等待皆已套,餘 1 筆為是否已過上限之判斷):剩餘時間可為負,直接交給計時器會使 Node 印出 `TimeoutNegativeWarning`(2026-12-31 hz2055)。保留 `waitUntil: 'networkidle'`(既有之「持續有請求」於 60 秒失敗之行為不變)。**例外(2026-12-12 h2p1105,裁示 6b)**:給了 `opt.rejectOnPageError: true` 而結果為 `no-load` 者,無從確認頁面錯誤皆已收到(依第 1 點,錯誤之順序保證以 `load` 為錨),該次嘗試以固定訊息 `waitPageSettled failed (no-load)`(anchor `fun(page)`;於 `page-settled` 事件與 `checkCancelled` 之後、`funPageWait` 之前拋出,`fixedErr` 登記,不經 `funLog`)失敗,依 `retry` 重試,全數失敗即 reject;同一嘗試已收到之頁面錯誤附於其後一行(`page error: … in pageerror`)。`busy`／`no-timer`／`error` 不在此例(`load` 已到,錯誤已收到)。選項未給或為 `false` 時本點前段不變。測試:`test/unit-pageNoLoad.test.mjs`(12 案:假瀏覽器 `cfg.load: 'reject'` 使結果為 `no-load`;兩模式 × 〔`true` → 固定訊息且截圖 0 次;`retry: 2` → 2 次嘗試、1 次 `retry` 事件;未給／`false` → 照常出圖;`true` 而 `settle: 'reject'`(`error`)→ 照常出圖;`true` 且有頁面錯誤 → 兩行〕;修前 6 紅 6 綠,綠者皆為行為不變之案)。
  4. **導覽**:`evaluate` 因執行環境銷毀而失敗時重新等待新文件之 `load` 與窗。
     **`funPageWait` 之等候**(2026-12-30 hp1975;單一擁有者 `waitPageFun`):每 `timePoll`(200ms)於頁面內執行一次,以其值為真為完成;回傳 Promise 者(非同步函數)以**解析後之值**判定——Playwright 之 `waitForFunction` 只看回傳值是否為真,Promise 恆為真,故另以所得 handle 之值再判,為假則 200ms 後再執行。拋錯或 Promise 被拒絕為該次失敗;合計逾 `timePageWait`(60 秒)為該次失敗(`funPageWait failed (Error)`);判定時頁面已導覽者於新文件重新等待(同步函數回傳真值後頁面隨即導覽者亦同;原為直接截圖,可能截到載入中之新文件);判定本身限時(至少 `timeProbe`),主執行緒卡住時不懸置。同步函數之行為與輪詢間隔不變。產生器函數(含非同步者)呼叫後只回傳迭代器而不執行其內容,恆為真:視同給了非函數,改用預設並於 `opt.debug` 時警告(以 wsemi `isCallbackFun` 判定;2026-12-31 hz2055,2027-01-01 gt2142)。
  5. **與 R17**:新步驟名 `waitPageSettled`;等待期間逾時之處置同其他頁面步驟;頁面關閉即結束等待(`page.on('close')`),不留 60 秒計時器。
- 盤點:Grep `waitUntil` 於 `src/`:只在 `exec` 之 `goto`、`setContent`,其後必經 `waitPageSettled`(站點全集 2 處,皆已套);Grep `page\.screenshot|waitPageFun\(` 於 `src/`:只在 `exec` 且在 `waitPageSettled` 之後;Grep `page\.waitForFunction` 於 `src/`:只在 `waitPageFun`;Grep `page\.on\(` 於 `src/`:`pageerror`(`rejectOnPageError` 才掛)與 `trackPage` 五個事件。
- 已知限制:①窗外之非同步(延遲超過 500ms 之計時器、巢狀計時器、窗後才發之請求)不在保證內,由 `opt.funPageWait` 表達;②請求結束與其回呼(`fetch().then`)之先後由瀏覽器排程,回呼於窗內執行屬實務保證(同為就緒工作,窗計時器至少晚 500ms 到期),非規範保證;③頁面把 `setTimeout` 換成不呼叫回呼者,等滿 60 秒才續往下;④worker、跨行程 iframe 之頁面錯誤走其他 CDP session,與主框架 `load` 無順序保證;⑤每次出圖約多 `load` 與最後一次請求結束之間的時間;⑥`funPageWait` 之值為非零 BigInt 者視為未完成(Playwright 之 handle 不帶 BigInt 之值,頁外無從與「解析為 `undefined`」分辨;2026-12-30 hp1975 之前之同步函數可完成),改回傳布林即可。
- `funPageWait` 等候之測試:`test/unit-pageWaitFake.test.mjs`(假瀏覽器＋假時鐘:輪詢間隔與上限、落定而非真值者再執行、滿 60 秒失敗、只剩 1 毫秒仍再執行、導覽、判定卡住、接近上限)、`test/unit-pageWait.test.mjs`(真 chrome:以圖之底色驗同步、非同步、回傳 Promise 三式皆等到完成才截圖,拋錯與拒絕為固定訊息)。
- 測試:`test/unit-pageSettleFake.test.mjs`(假瀏覽器＋假時鐘:事件順序閘門、窗之起算、窗內請求、導覽、五種結果、與 `timeout` 之互動、回調案)、`test/unit-pageSettle.test.mjs`(真 chrome:head 內同步阻塞 1500ms 使 `networkidle` 必早於頁尾腳本,決定性重現,不依賴負載)、`test/unit-dist.test.mjs`(打包後頁內等待函數可於頁面內執行)。
- 測試寫法:要重現本競態不必靠負載,`execJsHead` 同步阻塞 > 500ms 即可;假瀏覽器之 `cfg.load`/`cfg.settle`/`cfg.nav` 與 `page.emit`、`page.waitOrder` 控制順序。
- 以真 chrome 驗頁內腳本之效果(頁面錯誤、繪製)之測試(2026-12-12 h2p1079):依第 3 點,60 秒內未 `load` 時產品續往下,頁尾腳本可能尚未執行,其效果不在保證內;負載試驗曾見 `load` 逾 60 秒(`page-settled` 為 `no-load`),測試若照常斷言即以時長推論前提。改經 `test/tools/settledRun.mjs`:以 `page-settled` 事件驗前提(預設每次嘗試皆已 `load`,即結果皆非 `no-load`——依第 1 點,`load` 送達時同步頁尾腳本已執行、其前之頁面錯誤必已收到;`busy`／`no-timer`／`error` 不列入前提,免把產品之失敗當成環境而重做),不成立才再做下一次(連同首次共至多 3 次),前提成立之那次交呼叫端斷言(受測性質不重跑),全數不成立即失敗;該次呼叫拋錯時,前提成立者照常向上拋(受測性質之失敗),前提不成立者不計而做下一次(未 `load` 之頁面於負載下截圖亦可逾產品之 60 秒上限而失敗,與受測性質無關)。已套:`unit-pageError`「page errors are retried according to retry」、`unit-errors`「rejectOnPageError: page errors are kept when waiting fails」、`unit-cdnLibs` 之 single/alive 各 2 案、`unit-dist`「dist renders the same as src」(dist 一側之前提只排除 `no-load`、`busy`,頁內等待之結果本身為受測性質)。未套(同形、負載試驗未見失敗):其餘以真 chrome 斷言頁內效果之案(`unit-pageError` 其餘 5 案、`unit-pageSettle`、`unit-render` 等),見 `sgud/state/state.md` 待辦。
- settledRun 之前提改為逐次嘗試(2026-12-12 h2p1105,裁示 8a):預設前提 `isLoadedAll(rs, events)` 為「`attempt` 事件數 > 0,且與 `page-settled` 事件數相等,且無一為 `no-load`」——修前之「至少一筆 `page-settled` 且已收到者皆非 `no-load`」只看已收到之結果,漏判缺 `page-settled` 之嘗試:①某次嘗試於 `page-settled` 之前失敗(逾時、步驟失敗)而由下一次嘗試出圖,該次無 `page-settled`;②兩呼叫共用同一 onTrace 而其一未到 `page-settled`。逾時當下之步驟以 `attempt`／`page-settled` 之對數判定(逾時發生於 `waitPageSettled` 之前者,該次缺 `page-settled`,前提不成立而重做)。前提不成立之紀錄附 `/<n>次嘗試`。`test/unit-settledRun.test.mjs`(15 案:合成事件序列 12 案〔含兩案以舊判準為真、新判準為假之鑑別〕、重做／照常拋出／全數不成立之訊息 3 案)。
- 改經 settledRun 之輸出型案例(h2p1105 擴及,前提一律為事件判定):`unit-pageError`(其餘案:對照、reject、預設各案;原已套之重試案移除其逐案時限)、`unit-pageSettle`(`run` 輔助函數經之,onTrace 與 tracer 合併)、`unit-render`(`draw` 經之)、`unit-WHtml2png`(3 案)、`unit-alive`(第 1 案之 ok1、ok2;bad 為失敗案不計)、`unit-localRes`(`draw` 經之)、`api-ensureBins`(single/alive 守門案、`W_BIN_CACHE` 案;每次重做前 `close()` 並重設啟動紀錄)。各檔 `this.timeout(900000)`(至多 3 次 × 單次上限)。不改者及理由:`unit-alive` 第 2 案(close 於 funGetUrl 期間:不啟動、無輸出)、第 3 案(close 時有進行中呼叫:預期 `ok:false`、無輸出);`api-ensureBins` 之下載／快取案 T3~T7、fetch 攔截案、reject 案(不啟動)、靜態屬性案(皆非頁面輸出)。原已套之 `unit-errors`、`unit-cdnLibs` 與 `unit-dist` 之 src 一側自動改用新前提;`unit-dist` 之 dist 一側自給前提(`retry: 1` 為單次嘗試,其 `rs.length > 0` 即等同逐次判定;另排除 `busy`)。
- 改動範圍 → 測試:改 `exec` 之載入至截圖段、`waitPageSettled`、`trackPage` → 全套。

### R21 尺寸與倍率參數:非預期之輸入取預設,先以有效數字判定再取整(2026-12-12 h2p1079)
- 依據:dspec〈輸入參數之檢測機制〉K2(帶預設值之位置參數視同 opt 鍵)、K3(非預期之輸入 → 預設,不拋錯)。
- 規則 1(`core` 開頭):`width`、`height` 以 wsemi `isenum(v, { min: 0.5 })` 判定(有限數字或十進位數字字串,含前後空白之字串),不合即取預設(700、400),合者才 `cint`(四捨五入)——取整後恆 ≥ 1;`scale` 以 `isenum(v, { gt: 0 })` 判定,不合取 3,合者 `cdbl`。原「`width is not a number`」「`width <= 0`」等 6 個 reject 移除。`html` 須為非空字串(必填),否則 reject `invalid html: must be a non-empty string`(V19 格式;2026-12-31 hz2055)。
- 有效輸入之輸出不變:原本有效之輸入(正數、數字字串、≥ 0.5 之小數)取整結果與修前相同。
- 盤點:Grep `isenum\(|cint\(|cdbl\(` 於 `src/WHtml2png.mjs`:只有 `width`、`height`、`scale`(`retry`、`opt.timeout` 自 2026-12-19 起經 R24 之讀取器)。
- 已知限制(修前即有,本輪不改;外審 F4):三者皆無上限。極大之有限值(如 `1e21`、`'1e300'`)通過判定,於 `setViewportSize`／`newContext` 由 Playwright 拒絕,reject 字串為其原錯誤經 `errToMsg`(不經 R23 之固定訊息);是否設上限與上限值待裁示(K3 之「非預期之輸入」是否含過大值)。——h2p1105 已依裁示 3c 收尾,見規則 2。
- 規則 2(尺寸上限;2026-12-12 h2p1105,裁示 3c:實測後定為模組常數、不開放 opt、超過即固定訊息):
  - 程式須長成:`src/WHtml2png.mjs` 模組層常數 `widthMax = 100000`、`heightMax = 65536`、`scaleMax = 1000`、`outEdgeMax = 500000`(輸出圖之寬或高,即 `width*scale`、`height*scale`)、`pixelMax = 100000000`(`width*height*scale^2`);`core` 於規則 1 取整／取預設之後、`html` 檢查之前依此次序檢查,超過即 `Promise.reject('invalid <名稱>: must be at most <常數>')`(名稱依序為 `width`、`height`、`scale`、`width * scale`、`height * scale`、`width * height * scale^2`;dspec V19 格式、V20 不回顯值),不取得、不啟動瀏覽器。等號允許(`≤` 上限可出圖)。
  - 實測(本套件自帶 Chrome 138 無頭,修前 src,即上限未設時之落點;機器 RAM 21 GB、可用約 8~11 GB、8 核;「可用」欄為該案期間可用記憶體之最小值):

    | 群 | 寬×高×scale | 輸出 | 結果 | 耗時 |
    |---|---|---|---|---|
    | 寬 | 100000×20×1 | 100000×20 | 可出圖 | 1.2 s |
    | 寬 | 1000000×20×1 | 1000000×20 | 可出圖 | 2.1 s |
    | 寬 | 10000000×20×1 | — | `page.screenshot() failed (Error)`(原錯誤 `Unable to capture screenshot`) | 2.9 s |
    | 寬 | 10000001×20×1、1e9×20×1 | — | Playwright 原錯誤 `Protocol error (Emulation.setDeviceMetricsOverride): … not greater than 10000000` | 0.5 s |
    | 寬 | 1e21×20×1 | — | Playwright 原錯誤 `Protocol error (Browser.setWindowBounds): Invalid parameters` | 0.5 s |
    | 高 | 20×65536×1 | 20×65536 | 可出圖 | 2.7 s |
    | 高 | 20×100000×1 | 20×100000 | 可出圖 | 7.1 s |
    | 高 | 20×150000×1 | 20×150000 | 可出圖 | 19.7 s |
    | 高 | 20×200000×1 | 20×200000 | 可出圖 | 54.4 s |
    | 高 | 20×300000×1、20×1000000×1 | — | 卡在 `page.setContent()` 至逾時(探測給 `timeout: 60000`,強制結束瀏覽器) | 75.1 s |
    | 高 | 20×500000×1 | — | 卡在 `page.setViewportSize()` 至逾時(同上) | 75.1 s |
    | 高 | 20×10000000×1 | — | Playwright 原錯誤 `page.setContent: Target page, context or browser has been closed` | 2.8 s |
    | scale | 1×1×1000 | 1000×1000 | 可出圖 | 2.3 s |
    | scale | 1×1×10000 | 10000×10000 | 可出圖 | 4.8 s |
    | scale | 1×1×100000、1×1×1e21 | — | `page.screenshot() failed (Error)` | 1.8 s、3.2 s |
    | 像素 | 10000×10000×1 | 1e8 px | 可出圖(可用自 11.5 降至 10.0 GB) | 4.0 s |
    | 像素 | 16384×16384×1 | 2.68e8 px | 可出圖(可用降至 4.8 GB) | 15.6 s |
    | 像素 | 8192×8192×2 | 2.68e8 px | 可出圖 | 9.7 s |
    | 邊長 | 100000×1×10 | 1000000×10 | 可出圖 | 1.5 s |
    | 邊長 | 100000×1×20 | 2000000×20 | 截圖回空資料(`b64 is not an effective string`) | 1.4 s |
    | 邊長 | 20×100000×5、20×50000×10 | 100×500000、200×500000 | 可出圖 | 7.5 s、4.6 s |
    | 內容 | 1024×1024×1 每像素異色 | — | PNG 3.006 位元組/像素、base64 4.008 字元/像素 | 1.6 s |

  - 上限之依據與餘裕:`width` 取可行者(1e6)之 1/10;`height` 耗時隨高度急增(2e5 已 54 s,近載入步驟之 60 s 上限),取 65536(2.7 s),為 2e5 之約 1/3;`scale` 取可行者(1e4)之 1/10;`outEdgeMax` 取輸出寬可行者(1e6)之 1/2,輸出高 5e5 實測可出圖、高於 5e5 未測;`pixelMax` 取 1e8:像素數本身可行至 2.68e8(2.68 倍),但最壞內容之 base64 長度為 4.008 字元/像素,Node 字串長度上限 536870888 對應約 1.34e8 像素,1e8 之字串約 4.0e8 字元,為該上限之約 3/4。
  - 上限內之代表值(修後 src,真 chrome,`test/unit-sizeLimit.test.mjs` 同組):100000×1×1、1×65536×1、1×1×1000、100000×1×5、1×50000×10、10000×10000×1 於 single 1.4~4.4 s、alive 0.9~5.1 s 出圖,輸出之 IHDR 寬高與預期相符;3×3×3333(9999×9999)探測 single 5.1 s、alive 4.1 s。
  - 盤點:Grep `widthMax|heightMax|scaleMax|outEdgeMax|pixelMax` 於 `src/`:常數定義 5 處＋`core` 之檢查 6 處(訊息內引用常數)。
  - 測試:`test/unit-sizeLimit.test.mjs`(42 案:假瀏覽器——上限內 6 組 × 兩模式之 viewport 與 deviceScaleFactor、上限外 8 組〔每一上限逾 1 之最小值或其小數、`1e21`〕× 兩模式之訊息全等且替身未被啟動、取整邊界 `'100000.4'` 可/`'100000.5'` 拒;真 chrome——上限內 6 組 × 兩模式之 IHDR 寬高);修前(以 HEAD 之 src 跑假瀏覽器 30 案,真 chrome 12 案未跑)18 紅 12 綠(綠者為上限內之案,修前即可出圖)。
- 測試:`test/unit-inputCheck.test.mjs`(single 出圖取 viewport 與 deviceScaleFactor:無效 18 種〔0、負數、0.49 以下之小數、非數字字串、空白、NaN、±Infinity、null、true、物件、陣列、`'0x10'`、`'1e400'`〕→ 700/400;有效 8 種〔0.5→1、1.4→1、1.5→2、數字字串、前後空白、`'1e2'`、119.6→120〕;無效 `scale` 10 種 → 3、有效 4 種;皆未給 → 700/400/3)。

### R24 選項之讀取與給了而無效之處置(2026-12-19 hp1365)
- 依據:dspec〈輸入參數之檢測機制〉K3(非預期之輸入改用預設)及其例外(寫入目標、執行檔路徑等安全相關之鍵,無效即拒)、V19(訊息格式)、V20(不回顯值)。
- 程式須長成:
  - **快照**(2026-12-29 hp1762):`opt` 之全部鍵於進入點一次讀完(`getOptReader('w-html2png', opt, { keys: optKeys })`),陣列與 `URL` 物件於 `core` 之任何等待之前轉為字串陣列;其後呼叫端改寫、刪除或加上之鍵不影響進行中之呼叫。新增選項須同時列入模組層之 `optKeys`,漏列者會於等待之後才讀(`test/unit-optSnapshot.test.mjs` 由 JSDoc 取全部鍵名核對)。
  - `opt` 之各鍵一律經 wsemi `getOptReader` 讀取(只讀一般物件之自有屬性、每鍵只取一次);讀取器只在進入點 `WHtml2png` 建立一個,進入點以之讀 `mode`,再整份交給 `core`。不以 `get(opt, …)` 或 `opt.x` 直接讀選項。
  - 交給 wsemi 共用函數之設定(`getTrace`、`getDiag`)以 `rd` 檢測所得之值組新物件交之,不讓其讀呼叫端之 `opt`(dspec〈輸入參數之檢測機制〉§4)。
  - 安全相關之鍵(`executablePath`、`fdHtml`、`fdErr`)用 `rd.strict`／`rd.strictPath`:給了而無效即 reject,不改用其他值。`undefined`、`null` 視為未給(`executablePath` 之空字串亦同)。
  - **路徑於呼叫當時定案**(dspec〈輸入參數之檢測機制〉V25;2026-12-31 hz2055):收路徑之鍵先檢測,隨即於任何等待之前以 `toAbs`(`path.resolve`)轉為絕對路徑,其後(暫存檔、錯誤檔、重試時之啟動)只用該值;呼叫端其後切換工作目錄不影響本次呼叫。先檢測再轉:`path.resolve('')` 為目前工作目錄。取不到工作目錄(如該資料夾已被刪除)者維持原字串而不於此時失敗:三鍵皆有預設或未必用到,用到之步驟才以固定訊息失敗(R22、R23);不得直接呼叫 `path.resolve`,否則用不到該路徑之出圖亦失敗,且原生錯誤成為對外之訊息。
  - 其餘鍵給了而無效改用預設,`opt.debug === true` 時經 `opt.funLog` 或 `console.warn` 警告一次(同一行程同鍵一次)。
- 站點全集(給了而無效之處置;「非一般物件」指原型非 `Object.prototype` 亦非 `null` 者):

  | 鍵 | 讀法 | 給了而無效 |
  |---|---|---|
  | `mode` | `rd.enum` `['single','alive']` | `'single'` |
  | `executablePath` | `rd.strict`(字串) | 非字串 reject `invalid opt.executablePath: must be a string`;字串非既有檔案 reject(R22) |
  | `fdHtml`、`fdErr` | `rd.strictPath`(`nonBlank`、`winName`) | reject `invalid opt.<鍵>: must be a non-empty string`／`non-blank string`／`must not contain a NUL character`／`must not contain a blank path segment`／(Windows)`must not contain a name that is reserved on Windows or ends with a dot or space`／(Windows,最末段以外)`must not contain a parent folder name with control characters or <>:"\|?*`(不論本次是否寫入) |
  | `modeHeadless` | `rd.enum` `[true,false,'new','shell']` | `'new'` |
  | `stylesHead`、`scriptsHead` | `readList`(`rd.arr`;元素須為字串、有限數字或 `URL` 物件〔取檢測時讀得之 `href`,只讀一次,不經 `toString`〕;只有一個元素而為空字串者即 `['']` 亦屬無效) | 任一元素無效即整個鍵改用 `[]`;其餘空字串與只有空白之元素略過 |
  | `execJsHead`、`execJsPost` | `readJs`(字串視為一個元素,空白者視為沒有程式;陣列同上,元素須為字串或有限數字,`['']` 亦屬無效) | 同上 |
  | `funGetUrl` | `rd`(函數) | `null`(不用) |
  | `funPageWait` | `isCallbackFun`(排除產生器函數與已撤銷之函數 Proxy) | `null`(不用;警告為 `must be a function that is not a generator function`) |
  | `rejectOnPageError`、`writeError` | `rd`(布林) | `false` |
  | `retry` | `rd.int` `{ use: 'count', min: 1 }`(1~4294967295) | `3` |
  | `funRetry` | `rd`(函數) | `null`(不詢問,用完 `retry` 之次數;R26) |
  | `timeout` | `rd.num` `{ use: 'positive', max: 2147483647 }` 後向上取整 | `null`(不限時) |
  | `onTrace`、`funLog` | `rd`(函數)→ wsemi `getTrace`、`getDiag` | `null`(不用);`funLog` 之警告改用 `console.warn` |
  | `logDetail` | `rd`(布林)→ wsemi `getDiag` | `false` |
  | `debug` | `getOptReader` 自讀 | 須為 `true` 才生效 |

  `width`、`height`、`scale`、`html` 為位置參數,依 R21。非一般物件之 `opt`:寬鬆之鍵視為未給,讀安全相關之鍵時 reject `invalid opt: must be a readable object`。
- 收路徑之站點全集(V25):

  | 站點 | 轉絕對之處 | 判定 |
  |---|---|---|
  | `opt.fdHtml`、`opt.fdErr`(含預設 `./_convertTemp`) | `core` 之 `rd.strictPath` 當列 | 已套 |
  | `opt.executablePath` | `core` 之 `fsIsFile` 檢測之後 | 已套 |
  | `WHtml2png.ensureBins`、`src/ensureBins.mjs` 之 `opt.cacheDir`、`opt.mirror`,環境變數 `W_BIN_CACHE`、`W_BIN_MIRROR` | wsemi `fsEnsureBins` 於呼叫當下 | 由下層處理(本套件原樣轉交) |
  | 清單 `bin/manifest.json`、頁面函式庫 | 由模組位置推得(`src/pkgRoot.mjs`) | 不成立:與工作目錄無關 |

  盤點:Grep `strictPath\(` 於 `src/` 2 筆,皆於當列以 `toAbs` 包住;Grep `toAbs\(` 3 筆(上列三鍵);新增收路徑之鍵者須同樣處理。測試:`unit-cwdSwitch`(切換工作目錄)、`unit-diagSteps`〈取不到工作目錄…〉3 案與〈寫html暫存檔之步驟自身拋錯(取工作目錄失敗)…〉。
- `retry` 不另設較低之上限:只由使用端程式給定(伺服端之請求不得帶 `retry`)、長重試為合法用法、單次時長以 `opt.timeout` 限制;加上限會把合法整數靜默換成 3。
- 盤點(於 `src/WHtml2png.mjs`):Grep `get\(opt` 須 0 筆;Grep `rd(\.\w+)?\('` 16 列(含進入點之 `mode` 1 列、`funPageWait` 之 `rd.warn` 1 列);Grep `rd\.read\(` 1 筆(`readJs`,用以分辨字串與陣列);Grep `getOptReader\(` 1 筆(進入點);Grep `readJs\('` 2 筆(`execJsHead`、`execJsPost`);Grep `readList\('` 2 筆(`stylesHead`、`scriptsHead`);Grep `optKeys` 3 筆(註解、定義、進入點);Grep `\.enum\('mode'` 1 筆(進入點之 `mode`);Grep `rd\.strict(Path)?\('` 3 筆(`executablePath`、`fdHtml`、`fdErr`),新增寫入目標或執行檔路徑之鍵須用此系。
- 測試:`test/unit-optRead.test.mjs`(`retry` 以嘗試次數斷言、假時鐘;三個安全鍵之無效值 reject 且未啟動;各一般鍵之警告;單一無效元素之陣列;原型上之鍵不採用;`mode`、`debug` 各讀一次;預設資料夾;字串型 `execJs*`;常駐模式之寬高與閒置關閉;連結形式之 `executablePath` 與 html 暫存檔;陣列元素之規則、路徑段之無效值、`funLog` 收到之兩種形狀)。`test/unit-optSnapshot.test.mjs`(呼叫後改值、刪鍵、加鍵、改寫陣列與 `URL` 物件,各鍵於呼叫返回前各讀一次;假套件根)。`test/unit-timeoutFake.test.mjs`(pid 範圍、結束指令限時)。`test/unit-bundledChrome.test.mjs`(組內 `chrome.exe` 非恰一個之訊息、缺檔訊息列各組名、下載失敗之訊息為一行;假套件根)。`test/unit-cwdSwitch.test.mjs`(子行程於甲夾呼叫後立即切換至有同名項目之乙夾:兩模式 × 相對路徑、預設資料夾,絕對路徑,`ensureBins` 之 `cacheDir`、`mirror`)。
