# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.

## 2026-10-14/16 審計 run01

### 不要下載真 Chrome(約 200MB)
- 預設 Chrome 依 cwd 定位(現況),cwd=repo 根時用 `chrome/portable/…/138.0.7204.97/chrome.exe`,不觸發下載;**cwd 改到別處就會開始自 GitHub 下載**。
- 凡可能觸發下載之探測/測試,一律於子行程以 `node --import <fetch 替身>` 預載全域 fetch 替身:wsemi `fsDownloadFile` 用全域 `fetch`,src 與 dist(內嵌 wsemi)皆可被攔截,不需改產品碼。審計用之替身與假分片產生器:`tmp/probe/stub/fetch-stub.mjs`、`tmp/probe/stub/make-fake-shards.mjs`(zip 頂層須為 `portable/`,與真檔一致)。
- 跨行程競態要重現,假分片須節流(每片約 400ms);不節流時視窗太窄。

### 擷取實際組出之 html 而不開瀏覽器
- 給 `opt.funGetUrl`,於回呼中讀出暫存 html 後拋錯、`retry:1` → 可逐字取得 `g`,一格只需數毫秒(`tmp/probe/p01-template.mjs`)。

### 頁面端結果之語意斷言
- 頁內自檢後把整頁塗綠/紅,未塗(白)代表腳本壞掉;自檢碼本身以 `String.fromCharCode` 組期望字串,避免自身含 `$` 或 `<`。PNG 以 zlib 自解碼(`tmp/probe/lib/png.mjs`)取中心色/非白像素,不逐位元。

### Git Bash 與 node 之路徑
- `$(pwd)` 得 `/c/...`,交給 node 之 `--import file:///…` 會 ERR_INVALID_FILE_URL_PATH;用相對路徑或 `pwd -W`(Windows 形式)。

### 下游
- 依賴本套件者(本機自有套件庫內)只有 w-hc2png:引 main(dist,外部化),測試深層引用 `w-html2png/src/autoDownloadFiles.mjs`;其繪圖碼依賴模板之 `_`(lodash)。改 `exports`、模板函式庫、autoDownloadFiles 之回傳形狀前須評估。
- 兄弟套件 8 個(w-kriging、w-html2docx、w-docx2pdf、w-ffmpeg、w-docx2html、w-docx-split、w-process-status、w-dwload-dlp)沿用相同 autoDownloadFiles 樣式,不是本套件之下游。

### 建置驗證
- `toolg/gDistRollup.mjs` 寫死 `./src`、`./dist`(相對 cwd):驗證時把 src 與該腳本複製到 `tmp/build/<變體>/`,以 spawn 明定 cwd 執行,絕不在 repo 根跑(會清空 repo 之 dist)。(2026-11-02 依 dspec〈自有套件之發布與建置腳本〉撤,改回標準寫法)

## 2026-10-16 實作 run03

### 測試注入與安全網
- 下載核心以依賴注入測試:`ensureChrome({ manifest, fdChromeRoot, legacy:false, ... })`,清單指本機分片伺服器(埠 9040)之假分片;**一定要 `legacy:false`**,否則在 repo 內會命中 repo 自身之 `chrome/portable`(舊版面唯讀查找)而不下載,測試看似通過其實沒驗到。
- 會觸及公開 `autoDownloadFiles` 之子行程一律 `--import test/tools/fetchBlock.mjs`(只放行 127.0.0.1/localhost);在行程內開真 Chrome 之測試檔頂部 `import ./tools/fetchBlock.mjs`。
- 求「修前紅」時以 HEAD 之 src 加墊片(tmp/before-shims/,行為等價於 HEAD)逐檔跑 mocha(一檔載入失敗會中止整批),全程 `NODE_OPTIONS=--import=<fetchBlock>`;HEAD 依 cwd 定位,`tmp/before/chrome` 以 junction 指向 repo/chrome,事前事後比對受版控分片雜湊。

### junction 之刪除
- 刪 junction 一律 `fs.rmdirSync(link)`(或 `cmd //c rmdir`),不跟隨刪除目標;含 junction 之資料夾先逐一移除 junction 再遞迴刪除。

### 下游驗證(w-hc2png)
- 不改其 repo:複製(不含 node_modules/.git/tmp)至 tmp/hc2png,node_modules 逐項 junction 指回原處,唯 w-html2png 指向 tmp/stage/w-html2png(由新 src 建出 dist);stage/chrome 以 junction 指向 repo/chrome(新版之舊版面唯讀查找即可找到)。

### 外審派工
- opencode(deepseek)之 `bash:"ask"` 在非互動下被拒後,模型即結束、無產出;`bash` 改為指令樣式物件(`{"git *":"allow",...}`)實測無效。可行作法:維持 ask,並在提示詞文首明示「不要嘗試任何 shell 指令,改讀預先產出之 diff 檔」。
- opencode 讀 repo 以外之路徑會觸發 external_directory 詢問而被拒、模型即結束:派工前把背景文件複製進 repo 之 ./tmp 並改提示詞路徑;glob 工具看不到 node_modules(.gitignore),要在提示詞給明確路徑以讀檔工具直接讀。
- codex 以 `sandbox:read-only` + `--output-last-message <報告路徑>` 讓報告由 CLI 落檔,不需給寫入權。

### 其他
- `npm i lodash@^4.17.21` 實際裝入 4.18.1 並寫成 `^4.18.1`(與 CDN 現版相同),使「頁內 _.VERSION 等於本機版本」之斷言無法分辨本機或 CDN;改以 `context.setOffline(true)` 斷言才有分辨力。
- H3(alive 每次新 context)實測中位數 694ms vs 重用 634ms(+約 10%),依裁示未採。

## 2026-10-29 bin-html2png(改用 wsemi fsEnsureBins 之檔案組)

上兩節中「chrome 依 cwd/套件根之 `chrome/` 定位」「`ensureChrome`/`legacy:false`」「w-hc2png 測試以 junction 指 repo/chrome」等已隨自寫下載移除而不適用;現況見 `sgud/state/state.md`。

### 組之內容
- 舊碼直接啟動 `portable/App/Chrome-bin/<版本>/chrome.exe`(playwright 自給 user-data-dir),不經 `GoogleChromePortable.exe`;只含 `Chrome-bin/` 之組出圖與舊 portable 逐像素相同(testa、testb 對基準圖差 0)。查證腳本作法:以 `bin/chrome` 分割硬連結建本地鏡像 → `ensureBins({ cacheDir, mirror, offline:true })` → 兩個 chrome 各出圖比對。

### 測試供檔
- 出圖測試以 `test/tools/binEnv.mjs` 之 `await setBinEnv(tag)`:鏡像為 `bin/chrome` 分割之硬連結(不佔空間;只刪連結不動原檔;**不可對硬連結檔做竄改類測試**,竄改一律用假組或複本),組放預設快取 `<repo>/bin-cache/`(各測試檔共用)。冷跑(無 bin-cache)時 8 個 worker 各自解出再發布('exists'),約 +10 秒。
- 取得邏輯之測試用 `test/tools/fakeBundle.mjs`(同形小組:3 分割、5 成員＋1 個不列入之檔),假套件根為 `src/ensureBins.mjs`、`src/pkgRoot.mjs` 之副本＋假清單(`getFdPkg` 須 package.json 之 name 為 w-html2png),故變異 src 仍會被測到。
- fsEnsureBins 之同程序併發共用以「來源設定相同」判定,`fetch` 為每次新建之閉包時不共用('solo');併發測試須傳同一 fetch 參照。WHtml2png 不傳 fetch,故併發首呼叫共用同一次取得。
- 平行全套下各 worker 之首次校驗(雜湊 421MB)同時發生,會放大產品既有之頁面事件競態(`pageerror` 晚到、load 內塗色未入截圖);`setBinEnv` 於 before 先取得校驗一次使其不與出圖重疊。舊碼(定位只看完成標記)無此負載。

### 頁面事件競態之查證法
- 負載試驗:7 個行程反覆雜湊 `bin/chrome` 分割(CPU＋磁碟),單鎖內交替跑修前副本與現行碼之同一測試檔,比對失敗次數(`unit-pageError`「page errors are retried」舊 8/10、新 8/10 → 既有競態)。
- 歸因試驗須在他套件未佔另一槽時做;同時段他套件之變異測試會使失敗率劇烈上升(12 次中 9 次),結果不可用於歸因。
- 純 playwright 仿 single 流程(goto file://、頁尾 inline 拋錯、networkidle)20/20 於 goto 完成前收到 `pageerror`,故競態不在 playwright 之基本送達;下一步應在 WHtml2png 流程(`routeLibs` 之 route 攔截、模板)內以觀察回調記錄事件時點。(已查明,見〈2026-11-03 h2p236〉:該次仿製沒有 1.37MB 之 `wsemi.umd.js`,解析時間短,故重現不了。)
- mocha 之 JSON 報告(`--reporter json`)便於重複跑時收集失敗之案;要留失敗訊息時另存 `failures[].err.message`(本輪未存,事後無法回看)。

### 修前副本
- `git archive HEAD -- . ':(exclude)bin' ':(exclude)chrome'` 解到 `./tmp/<任務>/before/`,分割硬連結、`chrome/portable` 由分割解出、`node_modules` 以 junction 指回 repo;舊碼需 `w-zip`,以 `npm i --no-save w-zip@1.0.49` 暫裝(不改 package.json/lock),結束 `npm i` 清除。刪副本前先 `cmd //c rmdir` 拆 junction 並回驗 repo 之 node_modules 完好。

## 2026-11-03 h2p60(opt.timeout:單次出圖允許時長與瀏覽器卡死之處置)

### 測試鎖排隊久時的持鎖工作行程
- 測試鎖三槽被他套件 `npm test` 占用逾 1 小時時,每次迭代都重排隊不可行。作法:`nohup node <主控之測試鎖工具 quiet-run.mjs> --lock --name <名> --timeout 7200 -- node tmp/<名>/worker.mjs &`(detached),排到鎖後 worker 才開始,依序執行 `tmp/<名>/cmd/*.json`(`{id,args,env,cwd,timeoutSec}`),結果寫 `tmp/<名>/out/<id>.log|.done`,收到 `{quit:true}` 或閒置逾時即結束釋放;新指令檔按檔名排序即時被撿。不要在 worker 內再包 `quiet-run --lock`(同套件同時只能持一槽,會自己等自己)。背景指令時限(10 分鐘/2 小時)會殺掉排隊中的 quiet-run,故排鎖本身必須 `nohup`。

### 暫停真 chrome 的實測證據(只動本輪自己啟動者)
- Node 無跨平台暫停行程 API;psutil 未安裝時以 Python 標準庫 `ctypes`:`CreateToolhelp32Snapshot` 取父子關係 + `OpenProcess(PROCESS_SUSPEND_RESUME)` + `ntdll.NtSuspendProcess/NtResumeProcess`(`tmp/h2p60/susp.py`,以 driver 的 node pid 為根,找其子 chrome.exe〔=main〕與後代〔renderer/gpu/utility〕)。暫停前後都列出 main pid,清理只 `taskkill /T /F` 自己的 main。
- 暫停 renderer(main 仍可回應):頁面仍關得掉,下一次嘗試在 `context.newPage()` 才卡住 → 重啟;故救回同一張圖需 `retry` ≥ 3。暫停 main:`browser.close()` 不返回,須強制結束。

### 取得瀏覽器主程序 pid
- playwright 的 `browser.newBrowserCDPSession()` 送 `SystemInfo.getProcessInfo`,`processInfo.find(type==='browser').id` 即 chrome 主程序 pid;卡死後 CDP 不回應,故須在啟動後立即取(每世代一次)。取 pid 本身也要限時(`timeProbe`),否則卡住的瀏覽器會讓取 pid 一起卡住。

### 假 playwright 瀏覽器與假時鐘(unit-timeoutFake)
- 取代 `chromium.launch`(`test/tools/fakeChromium.mjs`),主程序 pid 指向測試啟動的真實空轉 node 行程,強制結束是否生效以該行程 `exit` 事件驗證;「pid 被重用」以「瀏覽器已斷線但 pid 指向仍存活的空轉行程」模擬,斷言該行程未被殺。
- `node:test` 的 `mock.timers.enable({ apis: ['setTimeout'] })` 只換 `setTimeout/clearTimeout`;`setImmediate` 仍真,故 `await new Promise(setImmediate)` 可作「讓 microtask 跑完」之同步點;`tick(ms)` 後必 flush 才可斷言。被測碼註冊計時器發生於 microtask 內,tick 前要先 flush(或等其前一個 trace 事件後再 flush)。
- **不要逐案 `mock.timers.reset()`/`enable()`**(h2p60 查出之偶發懸置,根因為推斷、以修前後失敗率佐證):Node 24 的 `reset()` 原始碼只把執行佇列 `shift` 清空,未重設各計時器的 `priorityQueuePosition`;推斷前一案被放棄之嘗試(orphan)其後才跑到的 `clearTimeout(舊計時器)` 會以殘留位置對新佇列 `removeAt`,把下一案的計時器(如 10 秒關閉限時)移除,該案即永遠等不到(未逐行驗證 `#clearTimer`)。現象:單獨跑過、同組連跑時 8/8 懸置、`--grep` 切換又過;改為整檔啟用一次後同檔連跑 10 次 10/10 通過。作法:整檔 `before` 啟用一次、`after` 才 reset,各案只相對推進;需真計時器的案放最後(案內 `reset()`)。
- 等事件的陷阱:`waitCount('step', n + 1)` 若該事件已全部發生則永遠不來,改用帶謂詞的 `wait('step', e => e.attempt===2 && e.step==='funPageWait')`。
- 真 chrome 的並發測試要「事件放行」另一個呼叫時,頁面端不可持續輪詢網路(`networkidle` 會等不到);改以 `funGetUrl` 回本機同源頁,`funPageWait` 內同步 XHR 讀 `/ready`(在 networkidle 之後才執行)。

### 輸入檢測
- `opt.timeout` 以 wsemi `isenum(v, { use: 'positive', max: 2147483647 })` 判定、`Number(v)` 取值(數字字串有效,`'10s'`、`0`、負數、`Infinity`、超上限皆視為未給);`'positive'` 為 `gt:0`,與 `'timer'`(含 0)不同。

## 2026-11-03 h2p236(頁面完成之判定:networkidle 早於頁尾腳本)

### 查根因的作法
- **不改 src 取事件時點**:探測腳本包裝 `chromium.launch` → `browser.newContext` → `context.newPage`(playwright 物件之實例屬性可覆寫),對頁面掛 `load`、`pageerror`、`console`、`request`、`requestfinished`,並包 `goto`、`setContent`、`waitForLoadState`、`evaluate`、`screenshot`,以同一 `Date.now()` 記時;src 副本與 repo 共用同一個 playwright-core(副本之 `node_modules` junction,Node 解析為實體路徑),故包裝對副本之 src 同樣生效。
- **`networkidle` 不是頁面事件**:`coreBundle.js` 之 `_startNetworkIdleTimer` 是 Node 端 `setTimeout(500)`,無進行中請求即起算,與 `load` 無關。讀 playwright 內部時直接 Grep `lib/coreBundle.js`(1.61 起 server/client 同檔,無 `lib/server/frames.js`)。
- **決定性重現不需負載**:`execJsHead` 同步阻塞 1500ms(解析器停住、無網路活動)→ `setContent` 於 1518ms 返回、`pageerror` 與 `load` 於 2660ms 才到;3/3 漏判。「負載」只是把解析時間拉長到 500ms 以上之一種方式。負載下之實例:wsemi 請求結束 1129ms → 載入返回 1632ms(恰 +503)→ 頁尾腳本 1927ms → `pageerror` 1930ms → `load` 1949ms,而截圖開始於 1632ms。
- **同步阻塞重現不了「白圖」**:主執行緒被 JS 佔住時,截圖要等它放開,放開後頁尾同步塗色已完成,修前也是綠(`unit-pageSettle` 之頁尾塗色、html 內容、`load` 內塗色 6 案修前即綠)。真實之白圖發生在主執行緒閒置而解析器仍停住之時(推測為大型腳本於背景執行緒編譯,未實測);修前會紅之塗色案要用「計時器塗色」,或以假瀏覽器閘門斷言順序。
- **未讀取 body 之 `fetch` 不算結束**:`fetch(url).then(paint)` 未讀 body 時 `requestfinished` 不發生(實測等滿 60 秒,`page-settled` 為 `busy`),playwright 之 `networkidle` 同樣視為進行中;測試要 `res.text()`。

### 測試
- 假瀏覽器之 `page.waitOrder(name, n)`、`page.emit(ev, arg)`、`cfg.nav`/`cfg.load`/`cfg.settle` 閘門可排出「`networkidle` → 頁面錯誤 → `load`」等順序。`mock.timers.setTime()` 只推進 `Date` 不觸發計時器,可驗「頁內計時器先於上限返回」之分支。
- 「失敗不報錯而只是不等」之設計(如頁內等待函數打包後失效)須以 `page-settled` 之結果斷言,否則整段保證無聲失效(`unit-dist` 已加)。

### 排鎖
- `quiet-run --lock-exclusive -- node batch.mjs <批次json>`:批次檔於取得鎖後才讀,排隊期間可持續補項目,取得一次獨佔就把要獨佔做的事做完,不重排。
- 負載試驗須於凍結碼,獨佔排隊可達 1～3 小時(本輪 17:45 排、撤回後 19:30 再排、21:04 才取得;他套件 `npm test` 單次近 2 小時):**先以一般鎖跑完決定性測試、變異與 5 次全套,再排獨佔**,批次依優先序排,時限到可中止而以完整輪計次。
- 壓力下單輪(8 檔子集)約 35 秒;全套約 65 秒。

### 修前副本之鏈結
- Git Bash 以 `cmd //c mklink //J` 建 junction 時,雙引號內 `\\$d` 之 `$` 被跳脫而字面化,建出 `h2p236$d$sub` 之連結;改以 `.mjs` 之 `fs.symlinkSync(target, link, 'junction')`。刪除前以 `lstatSync().isSymbolicLink()` 不跟進列出,`fs.rmdirSync` 只拆連結本身。

### 工具
- ESLint 8 以非 ASCII 絕對路徑為參數時回「No files matching」;以 `quiet-run --cwd <repo> -- npx eslint --ext .mjs src test` 之相對路徑執行。
- 1.0.53 以前之 `downloadFiles` 自 `github.com/yuda-lyu/w-html2png/raw/refs/heads/master/chrome/` 下載;1.0.54 起釘 `5ebfb11f…`。查舊版下載來源用 `git grep -n "github" <提交>^ -- src`。

## 2026-11-13 pm-h2p(改經 w-playwright 啟動,規則 R19)

### 帳號鎖定之安全紀律下如何試跑
- 自帶 Chrome 138 早於 153(上游:152 不觸發、153 起觸發),但仍先做**一次受控啟動**(經 w-playwright、`W_PLAYWRIGHT_LOGON_GUARD=1`)並以 `cscript //nologo <badpw 讀取腳本> <帳號>` 前後讀錯誤次數(0 → 0),才跑會大量啟動之全套;全套以 `mocha --parallel --jobs 4` 限並行數——登入守門只在行程內依序,跨行程同時讀到 0 會同時啟動,限 jobs 即限「守門擋下前可能之最大增量」。
- **修前對照不得以 playwright 直接啟動真瀏覽器**:新接線測試之 `executablePath` 取「存在之非執行檔」(測試檔自身),未經替身之啟動於 `CreateProcess` 即失敗(`spawn EFTYPE`),不起任何程式,修前之紅與變異之紅皆可安全取得;修前副本以 `git archive HEAD src toolg package.json` 解到 `./tmp/`,其 `node_modules` 由上層 repo 解析,不必建 junction。

### 測試之改寫
- **w-playwright 呼叫替身之前有非同步前置**(環境、版本、登入守門開啟時以 cscript 讀錯誤次數,約 0.1～1 秒):修前 `chromium.launch` 於 `getGen`／`acquire` 當下同步被呼叫,假時鐘之測試在 `step: strategy.acquire` 後即 `tick` 而預設「啟動已發起」;遷移後 13 案失敗(`env.launches[0]` 為 undefined、逾時落在錯的步驟)。修法為事件同步 `env.waitLaunch(n)`(假 BrowserType 之 launch 被呼叫才解決),不改斷言、不加延時;未開登入守門時前置只有 microtask,故此類失敗只在守門開啟之環境現形。
- 替身之拋錯由 w-playwright 轉為 `E_LAUNCH`(固定詞彙),原錯誤不入訊息;`unit-dist` 原以「錯誤訊息含執行檔路徑」斷言所啟動者,改以預載(`test/tools/recordLaunch.mjs`)於子行程內 `createRequire(<dist 檔>)('w-playwright').setBrowserTypeForTest(...)` 記錄——須自 dist 檔之位置解析,才與 dist 之 `require('w-playwright')` 共用同一模組實例。
- 登入守門之拒絕路徑以子行程設 `W_PLAYWRIGHT_LOGON_GUARD=1`、`USERDOMAIN` ≠ `COMPUTERNAME`(w-playwright README:非本機帳號即讀不到而拒絕)取得,不需讀內部模組,且只會更嚴、不放寬父行程之守門。
- `unit-timeoutFake` 之「同一世代同時兩個瀏覽器層逾時」案有除錯用之真實計時器(`realSetTimeout` 8 秒印 `DBG`),其 `clearTimeout` 於假時鐘下清不掉,整檔跑超過 8 秒即於輸出末尾印一行 `DBG`(既有,非失敗)。

### 驗證
- 基準圖之精確比對:以 `tmp/` 探測腳本自 `test/unit-WHtml2png.test.mjs` 抽出 testa、testb 之 html 重出,與 `test/test-scla.b64`、`test-sclb.b64` 比對 base64 逐字相同(差異像素 0)——同 Playwright 1.64.1、同參數只多守門之 `--disable-features`,Chrome 138 輸出不變。
- wsemi 1.9.64 起 `E_OFFLINE_MISSING` 之訊息只列組名並指向「this error 之 `missing` 欄位」,但 `WHtml2png()` 以字串 reject、無此欄位,透傳會誤導,故該碼之字串由 `getBundledChrome` 之接收處自組(只含組名與「呼叫 `ensureBins()` 讀 `err.missing[]`」);檔案組之 `err.missing[0].bundle` 為 `{ id, files[], archives[] }`(`files[]` 逐成員 `path/sha256/size/missing/cachePath/mirrorPath`,`archives[].parts[]` 為各分割 `name/sha256/size/url/mirrorPath`,`archives[].archive` 於分割型為 null),假組(`fakeBundle`)測試以此驗逐成員與分割。

## 2026-12-12 h2p1079(context 上限、尺寸 K3、executablePath 固定訊息、截圖診斷出口、負載下三項偶發失敗)

### `browser.close()` 不是「斷線」之時點(排程第 377 項)
- Playwright 之 `browser.close()` 於連線斷開(`disconnected`)後,仍等瀏覽器行程結束與刪除暫存設定檔才返回;負載下實測斷線 19ms 而 `close()` 返回 15177ms。逾時處置若只等 `close()` 返回,10 秒判為關不掉,此時 `isConnected()` 已為 false,不殺(`no-pid`/`gone`),`browser-close` 卻記 `closed: false`——與實況不符。修法:監聽 `disconnected`(於呼叫 `close()` 之前掛上),先到者為準(R17 規則 6)。
- 查法:在修前鏡像根放一個探測測試,包裝 `browser.close` 並對 `disconnected` 記時(`Date.now()` 同源),負載下跑數次寫 jsonl;再以假瀏覽器之 `cfg.close = 'slow'`(立即斷線、`close()` 待閘門放行)決定性重現,不靠負載。
- 派工書所寫之失敗點(`context.newPage()` 之步驟事件)與主控歷史紀錄不符,實為 `unit-timeout.test.mjs` 之 `browser-close.closed === false`;先查歷史紀錄之行號再假設根因。

### 負載試驗之設計
- 以「每個 node 行程之事件迴圈每 1000ms 阻塞 400ms」(`NODE_OPTIONS=--import` 預載)＋6 個低優先權之 CPU 壓力行程跑全套 15 檔,13 分未完成而被收掉(無負載 80 秒);`--reporter json` 只在結束時寫檔,懸置即全無資料(模式 B 同樣 13 分未完)。`--reporter json-stream` 與 `--parallel` 互斥(mocha 12.0.3 起即報錯離開,0 案);改為每檔各起一個 mocha 行程同時並行(與 `--parallel` 每檔一個 worker 同),各以 `--reporter json --reporter-option output=<檔>` 落檔,無報告檔之檔即未完成者;並只跑與偶發失敗相關之檔。
- 獨佔鎖(`--lock-exclusive`)擋住全機他套件之測試;連續多輪時每輪之間 `sleep` 數十秒,讓排隊者取得鎖,否則下一輪於上一輪釋放之同一秒即取得,他套件與自己之一般鎖工作(紅測)一直排不到。要中止批次時只結束迴圈之 shell(`kill <bash pid>`),進行中之那一輪照常收尾。
- 獨佔請求排隊期間,新之一般鎖請求一律讓行;而整段持鎖之工作(mutcheck 跑完全部變異才釋放)在前時,獨佔要等它們全部結束。故排隊前先看鎖之持有者(鎖目錄 `pkg/` 下各套件之 `owner.txt`、`queue/`):有整段持鎖之長工作時先不排,待自己之一般鎖工作做完再排,否則自己與他組之測試一起被擋。
- 主控之 mutcheck 只取它自己之 repo 鎖(防同一工作樹兩個 mutcheck),不取測試鎖;要與獨佔負載輪、他組測試排隊者,一律以 `quiet-run --lock` 包起來執行。曾以串接腳本直接起之,於負載輪排隊期間逕自跑基準,所幸尚未改寫 src 即察覺終止(journal 之 `current` 為 null、src 之 sha256 與 `orig/` 相同)。
- 改 `quiet-run` 之引數後以 `ps -ef` 看實際命令列:曾把 `--lock-wait 7200 --name` 改成 `--lock-wait 7200--name`(漏空白),等待秒數成 `NaN`,只見 Node 之 `TimeoutNaNWarning`,排隊本身照常而不報錯。

### 測試寫法
- 修前鏡像根:`git archive HEAD src` 解至 `tmp/` 下,紅測時測試檔與 `test/tools/` 用現行版(新案依賴假瀏覽器之新開關),`package.json` 一併複製;`node_modules` 向上解析至 repo 根。
- context 上限之測試以假瀏覽器之 `newContext` 記錄每個 context(含 `deviceScaleFactor` 與 `closed`),以「開著者之數目」與「被關閉之 scale 次序」斷言;同一 context 被兩個呼叫並用時,頁面與呼叫之對應不定,以 `Promise.race`/`Promise.all` 等頁面而不假設次序。
- 診斷出口之測試把假錯誤訊息塞入假憑證(網址帳密)、假路徑、協定字樣,斷言 reject 與錯誤檔不含任一字樣,`funLog` 之 detail 含原錯誤而網址帳密已遮(本輪只斷言網址帳密被遮;一般路徑是否被遮未斷言,依 wsemi `getDiag` 之規格)。
- dspec D5 之共用語料接線:先列出語料全部 `wire` 案(`corpus.cases.filter((c) => c.wire)`),逐案讀其 `make`／`call`:以 `getDiagSecrets(ctx.src())` 登錄秘密者(本套件未宣告秘密來源)、綁定宣告之 `codes`／`types` 者、測本套件未用之函數者才是不適用;其餘一律經真實呼叫點跑(假瀏覽器之 `cfg.screenshot` 為函數,拋出語料之值)。初版只接 T07／K09／C01,把 P01(存取器不得被執行,不需秘密)一併歸為不適用,事後逐案盤點才補上。
- mutcheck 之存活者多為「本輪新寫而只有成功路徑之案」:先斷線再逾時之關閉、被逐出者關閉失敗、context 建立失敗、同一 scale 重用、截圖選項之值、已放棄嘗試之截圖錯誤;補案時順帶給假瀏覽器加開關(`newContext: 'reject1'`、`contextClose: 'reject'`、`screenshot` 為函數、記錄 `screenshotOpts`)。收集未處理之拒絕要自己掛 `unhandledRejection`(mocha 不把案內之未處理拒絕判為失敗),等兩輪 `setImmediate` 後再比對。
- 交付前跑 eslint(`node node_modules/eslint/bin/eslint.js -c .eslintrc.js --no-eslintrc <檔>`):本專案規則 `promise/param-names` 要求 `new Promise((resolve) => …)`,寫成 `(r) =>` 即報錯;本輪於全套 ×2 之後才跑而須再重跑該檔。
- 負載下之真 chrome 案(236/183 與 `unit-timeout` 頁內等待卡住):失敗皆為「前提沒到」而非受測性質錯——`load` 逾 60 秒使 `page-settled` 為 `no-load`、產品依 R18 續往下(頁尾腳本未執行:頁面錯誤漏判、圖為白),或 8 秒之 `opt.timeout` 落在 `waitPageSettled` 而未進入 funPageWait。產品之 60 秒上限是設計(R18 第 3 點),測試卻以「必於上限內載入」「8 秒內必進入 funPageWait」之時長推論前提。改法:前提以 `onTrace` 事件判定(`page-settled` 皆非 `no-load`,即已 `load`——前提只取受測性質所需之最小保證,`busy`／`no-timer`／`error` 若也列入前提,頁內等待本身之缺陷會被當成環境而重做;`timeout` 前已有該次之 `step`=`funPageWait`),不成立才再做(逾時案改用較長時長),成立之那次才斷言;受測性質不重跑,全數不成立即失敗。不可只把時長加大(負載下載入時間無上限),也不可把受測性質之失敗拿去重試。
- 上條之第 1 版於修後第 1 輪(模式 A)仍紅 4 案,皆非受測性質之反例,卻暴露兩處設計瑕疵:①前提不成立之那次若以拋錯結束(未 `load` 之頁面於負載下截圖亦逾產品之 60 秒上限),第 1 版照常向上拋而判紅——前提以事件判定之後,「前提不成立之那次」不論成敗皆不計;②逾時案之允許時長須落在(到達 funPageWait 之時刻 t,t＋60 秒)內,而 `waitPageSettled` 本身至多 60 秒,負載下 t 可逾 60 秒,只取小於 60 秒之時長就涵蓋不到;末項取 100 秒,超過 t＋60 秒時內部上限先到而無逾時,事件判定照樣判為前提不成立,不會誤判。另:暖機等前提呼叫亦會因截圖逾上限而失敗,也要以前提處理(有上限地再做)。教訓:前提之事件判定與「有上限之再做」要涵蓋呼叫之所有結束方式(成功、拒絕),時長之上下界要對照產品自身之各段上限推出,而非憑經驗挑數字。
- 上條第 2 版經第二次外審再修(第 3 版):上條「超過 t＋60 秒時事件判定照樣判為前提不成立」不完全成立——內部上限先到後續往截圖,截圖於負載下逾時,舊前提(逾時前曾有 `step`=funPageWait)仍判成立而訊息斷言紅;retry 案若一次逾時、另一次內部上限先到而成功,舊前提(只看已發出之 `timeout`)亦判成立。改為「每次嘗試皆逾時,且逾時前同一嘗試之最後一個 `step` 為 funPageWait」;不取 `timeout` 事件自身之 `step` 欄(那是受測性質,取之則產品誤報步驟會被當成環境)。並發不牽連案原先先斷言 A 再驗 B 之前提,B 於瀏覽器層逾時(依 R17 關閉共用世代)時 A 失敗屬規格而被誤判紅;斷言另一呼叫「不被牽連」前,先確認本呼叫之失敗落在規格保證不牽連之那一層。教訓:以事件判前提時,要判的是「逾時當下」之狀態與「每一次嘗試」,不是「曾經到過」與「有一次」;以合成事件序列對照新舊判定數秒即得(本輪 8 例:新判定全符,舊判定於上述兩情境誤判成立)。

## 2026-12-12 h2p1105(尺寸上限、全部步驟之固定訊息、no-load 與 rejectOnPageError、settledRun 逐次判定、R17⑥／R20④⑤收尾)

### 尺寸上限之實測
- 探測腳本以 `quiet-run --lock` 包起,逐案記「輸入 → 結果 → 耗時 → 期間可用記憶體最小值」,並給 `opt.timeout: 60000`:高度之耗時隨高度急增(2e5 約 54 秒,3e5 起卡在 `setContent`／`setViewportSize`),不給時限則一案卡 60 秒以上且結果只是「卡住」。以修前 src 跑,同時得到「上限未設時之落點」(Playwright 原錯誤、截圖失敗、回空資料),即上限之必要性證據。
- 像素上限不能只看「能不能出圖」:以每像素異色之最壞內容量得 PNG 約 3 位元組/像素、base64 約 4 字元/像素,Node 字串長度上限(536870888)對應約 1.34e8 像素;2.68e8 像素以單色內容可出圖,換成雜訊內容即超過字串上限。

### 診斷出口與遮罩
- wsemi `getDiag` 之 `diag.err` 連引號內之路徑也遮(Node 之 `ENOTDIR: not a directory, mkdir '<路徑>'` 變為 `mkdir '***'`);斷言 funLog 之 detail「含假路徑標記」之案因此紅。改斷言 detail 以 `${errCode}: ` 起首(原錯誤確實交出),標記不在引號內者(如 `unlinkSync` 替身之訊息)才斷言含標記。
- 固定詞彙之錯誤以模組層 `WeakSet` 登記、待轉之步驟錯誤以 `WeakMap` 登記,判定時不讀錯誤物件之屬性(使用端或依賴拋出之物件可能帶拋錯之 getter);`failed()` 為唯一轉換點,`c.cancelled` 時不輸出診斷。
- 假瀏覽器之步驟錯誤(`FAKE_STEP_ERROR(op)`)一律含假憑證、假路徑、協定字樣與步驟名,每個站點以同一組斷言(reject 全等、不含任一字樣、funLog 恰一次、console 為空)跑兩模式;修前 27 紅 2 綠(綠者為前一輪已改之截圖站點),即站點表之鑑別力。

### 收尾類
- R20④ 之「釋放不在 finally」:頁面流程改為 `try { 取得 → 開頁 → 出圖 → 關頁 } finally { 補關頁面(pageOpen); 釋放 }`;補關以 `Promise.resolve().then(() => page.close()).catch(() => {})` 包住,使同步拋錯亦被吞(原錯誤已由 exec 回報)。以 `page.on` 拋錯(開頁後、頁面步驟之外)為測試注入點,single 斷言瀏覽器關閉 1 次、alive 以其後之逐出事件 `busy: false` 斷言已釋放。
- R20⑤ 之「await 後再比對世代」:以假瀏覽器 `newContext: 'gate'` 扣住建 context,於閘門內呼叫 `WHtml2png.close()` 再放行,決定性重現,不靠時序。
- 同一點之另一半由外審(h2p1105 F1)找到:假瀏覽器之 `gate` 不隨斷線拒絕,只驗到「建立成功後比對世代」;真 playwright 於瀏覽器關閉時拒絕進行中之呼叫(`TargetClosedError`),實際會走 catch 而得 `browser.newContext() failed` 並交診斷。**假替身之閘門只模擬了「慢」,沒有模擬「關閉時之拒絕」**:替身之每個可扣住之步驟,要問「真實物件於扣住期間被關閉時是 resolve 還是 reject」,兩分支各一案(本檔以 `hang`〔斷線時拒絕〕補上)。修法為 catch 內先比對世代,關閉所致者同一固定訊息、不交診斷、不標世代。
- 外審與 mutcheck 同時跑時,審查者讀到的 src 是正被變異之檔(某一變異已套用);核對外審條目時改讀 mutcheck 之未變異副本(`<out>/orig/`),並把兩者錯開(先審後變異,或審 diff 之快照)。
- settledRun 之舊前提(至少一筆 `page-settled` 且已收到者皆非 `no-load`)只看已收到之結果,漏掉「某次嘗試於 `page-settled` 前失敗而下一次出圖」與「共用 onTrace 之兩呼叫其一未到 `page-settled`」;改為 `attempt` 數 > 0 且等於 `page-settled` 數。以合成事件序列(含舊判準為真、新判準為假者)寫成 `unit-settledRun`,不必等負載重現。

### 變異驗證
- 子集之 mutcheck(`--test-cmd` 10 檔、`--parallel`)有 38 個逾時,工具之心跳分類多為「sync」;改以同一子集 `--no-parallel --bail`(並 `--timeout-min 150`)重跑,38 個全數於數秒至 42 秒內被殺。成因:各測試檔之 describe 層 `this.timeout(60000)` 蓋過命令列之 `--timeout`,變異使多案各自等候事件至 60 秒,同一檔內依序累加而逾工具之單次時限;並非同步懸置。逾時列先以 `--bail` 重跑,不要先記為「偵測(懸置)」。
- 只以子集跑之變異,其存活者先以真正涵蓋該站點之測試檔重跑(`--test-files` 或全套 `--test-cmd`)再判:啟動失敗之訊息(由 `unit-wpwLaunch` 驗)、補關頁面之 `await`(全套才有之案)皆屬此類;以全套仍存活之防禦分支(exec 全攔截後之 `.catch`)以「全套含任意值語料仍不進入」為不可達之證據。
- 替身之「錯誤所附欄位」(如建立失敗之錯誤附世代 `whGen`,供重試前關閉本世代)須有「重試於新世代」之案;只斷言訊息者,拿掉該欄位之變異存活。假瀏覽器各實例於建立時複製 `env.cfg`,要「第一個瀏覽器失敗、其後正常」者,於 `env.waitLaunch(1)` 之後改回 `env.cfg`。

## 2026-12-19 hp1365(選項讀取改用 getOptReader、改用 wsemi 既有函數)

- wsemi 之 `fsWriteText`、`fsDeleteFile` 回傳之 `error` 已遮去原生訊息與路徑(只剩固定摘要),原錯誤只交它們自己的 `opt.funLog`(label 為其固定字樣)。本套件 R23 要把原錯誤併入自己的診斷出口,改用即斷掉這條路,故寫錯誤檔與刪 html 暫存檔保留原寫法。
- 換成 `htmlEncode(v, { onlySymbols: true })` 時,既有「網址逐字填入」之 60 格測試會紅 8 格(含 `& < > ' `` ` `` 之字樣);期望值以測試內自寫之六字元逸出計,不沿用被測端之函數。
- 選項之警告測試比對整句(描述與預設值),只比開頭時 `defDesc`、`desc` 之變異全部存活。

## 2026-12-29 hp1762(外部審查所提各項之修正)

### 常駐模式
- **「判斷是否已關閉」只在流程開頭做一次不夠**:`onTrace` 之 `step` 事件是呼叫端之程式,可在其中呼叫 `WHtml2png.close()`;判斷須放在最後一個回呼之後、啟動或取用之前。盤點以「判斷」與「使用」之間是否夾有回呼或 `await` 為準,不以有沒有判斷為準。
- **以「是否為現行世代」判斷瀏覽器能不能用,在加入「作廢」之後即失準**:作廢之世代已非現行,但仍有呼叫合法使用中。改以世代自己之 `live` 判斷,否則修一個缺陷會中斷同一瀏覽器之其他呼叫。
- 作廢與逾時處置分成兩個動作(`retire`、`heal`):前者瀏覽器仍可回應,等使用中者結束才關;後者已卡住,立即關閉。

### 改用 wsemi 之寫檔函數
- wsemi 1.9.129 起 `fsWriteText`、`fsCreateFile`、`fsDeleteFile` 之 `error` 附不可列舉之 `cause`(Node 原錯誤),2026-12-19 所記「改用即斷掉診斷出口」之理由不再成立;`EEXIST` 為其自行判定而無 `cause`,取用時須退回 `error`。
- 換用前以兩版對拍(既有檔、既有資料夾、上層為檔案、寫到一半),差異只有 `EEXIST` 之細節文字。`fsDeleteFile` 拒絕連結,由既有測試擋下。

### 測試
- 假瀏覽器於啟動時複製當時之 `cfg`:常駐模式中途改變行為須改 `env.launches[i].cfg`,只改 `env.cfg` 對已啟動者無效。
- 需要「組內 Chrome 檔」之案於修前鏡像會因鏡像沒有 `bin/` 而紅,不是真的先紅;修前紅之清單須逐案看訊息,這類剔除不計。
- 逐案各啟動一次替身瀏覽器之檔,改以常駐模式重用同一個後由 25 秒降為 8 秒;斷言對象為組出之頁面者可如此改。
- 以 `WeakRef` 斷言物件已不被保留之案,先排除替身自己之持有:假瀏覽器預設所起之空轉子行程,其 `exit` 監聽會持有該瀏覽器至收尾,須給 `cfg.pid: null`;另以刪去清除登記一行之副本確認該案會紅。
- 變異測試遇檔內 `this.timeout(60000)` 時,`--test-timeout` 蓋不過去,懸置之變異每案等滿 60 秒;以預載模組把 mocha 之時限上限取為數秒,不必改測試檔。

## 2026-12-30 hp1975(同時出圖得到重複拼貼之圖、funPageWait 之非同步、funGetUrl 之放開、funRetry、啟動失敗之診斷)

### 重複拼貼之圖:重現方法
- **成因是視窗重新排版,不是負載**:加大同時張數或多跑幾次只得到 0～數%;以閘門固定步驟先後後,修前版 20 組全數得到壞圖(時間差 20 毫秒;換 7 種時間差則 21 組中 16 組)。程式為 `test/tools/tileRepro.mjs`:A 開頁 → B 開頁 → 兩頁各自設大小與載入 → B 截圖完成而扣住關頁 → A 開始截圖,`msClose` 毫秒後放行 B 關頁。
- **兩頁「同時」開頁會重現不出來**(第一版重現程式 0/20,換 10 種時間差仍 0/40);推測為 context 尚無視窗時,兩個同時之 `newPage` 各得一個視窗,不是同一視窗之兩個分頁(同時開頁時之視窗編號未量)。改為等 A 開頁完成 B 才開頁即重現。使用端所見「每張錯開 40 毫秒才有、錯開 0 毫秒皆無」與此相符。
- **一次探測得 0 不代表該因素無關**:早期一組「截圖中關另一頁」為 0/35,差別只在 A 先設好大小才開 B(A 當時在前景,其內容區與視窗同大小,回到前景時不必重新排版)。判斷一個因素無關之前,先確認該組之其他步驟順序與產品相同。
- 重複之週期為當時視窗內容區之大小(884×695、1264×715、584×395 皆見過),不是要求之寬、高:使用端所附之壞圖,目測像 900×700,由像素找週期為 884×695。以「寬、高為週期」之偵測會全部漏掉。

### 重複拼貼之圖:對照試驗(壞圖次數/次數;自帶 Chrome 138,寬 900、高 700、倍率 3,除另註)

| 對照(A 為被截之頁;皆為同一 context,除另註) | 結果 |
|---|---|
| 觸發:先開 A、再開 B(A 轉為背景),兩頁各設大小,A 截圖中關 B;時間差 20～140 毫秒輪替 | 2/8 |
| 同上,時間差固定 15、30／45／60／75、90 毫秒 | 12/12／2/6／1/6／0/12 |
| 同觸發而不關 B | 0/8 |
| 同觸發而 A 先設好大小(在前景時)才開 B | 0/8(另一支 0/35) |
| 同觸發而 A、B 各自 context | 0/8 |
| 同觸發而 A、B 各自視窗 | 0/8 |
| A 在前景,截圖中 B 設大小 | 1/8 |
| A 在前景,連續截圖中直接改該視窗之大小 | 15/15 |
| A 在背景,連續截圖中改該視窗之大小 | 0/21 |
| A 先設好大小;連續截圖中切換前景／開關他頁／他頁截圖／他頁走完整流程 | 0/18／0/14／0/11／0/10 |
| A 回到前景後截圖中,同 context 另開一頁並設大小(Playwright 之 `newPage` 即會設定視窗大小) | 0/4(次數少;使用端另有一次於不停開關他頁時得 1/25) |
| 連續截圖中,另一 context 開關頁／走完整流程 | 0/13／0/13 |
| 倍率 1(同觸發) | 3/20 |
| 完整版 Chromium 161(同觸發,倍率 3;時間差 10／20、30、45 毫秒) | 4/4／0/12 |
| headless shell 161(同觸發,倍率 3;時間差 10、20、30、45 毫秒) | 0/16(修前版之重現程式 10 組 20 張亦為 0) |

- 歸納:壞圖須同時有二——被截之頁在前景(或截圖中回到前景),且其內容區大小於截圖中改變。A 於背景時才設大小者,回到前景即被排成當時視窗之大小而改變;已與視窗同大小者不變,故不壞。
- 直接以 Playwright 探測時,關頁落在截圖開始後約 10～60 毫秒才中;經本套件之重現程式,10～110 毫秒皆可得(7 種時間差各 3 組,共 21 組中 16 組)。推測為 Chrome 已放大顯示區而尚未取像之期間,圖愈大愈長,故倍率 3 較易發生;未以 Chrome 內部紀錄證實。
- 自開 context 之其他套件(每次出圖一個 context、其中只有一頁)依此機制不會發生;共用 context 而同時開多頁截圖者會。
- **以 headless shell 驗不出此問題**:同版之完整版 4/4 而 headless shell 0/16。自帶者為完整版 Chrome,故以 Playwright 預設之無頭瀏覽器(headless shell)寫重現程式會得到「沒有問題」之假結論。換版重驗須用完整版;完整版之 Chromium 153 起每次啟動有一次錯誤密碼之登入嘗試,啟動次數壓到最少(一次啟動跑完各組)。
- 修前修後之張數:自帶 Chrome 138、時間差 20 毫秒,修前 20 組 40 張得壞圖 20 張(每組必有一張),修後 90 組 180 張為 0;修後之版本未在完整版 161 上驗(依機制判定)。

### 修正之選擇
- 選「每個 context 同時只供一個呼叫使用」而非「開關頁與截圖互斥」:互斥須把開頁、設大小、關頁全部與任何進行中之截圖錯開,同時出圖會退化為接近依序,且漏掉一處即復發;獨占則使「同視窗之他頁」不存在。
- 對應之測試若只驗「結果圖正確」,在快機器上可能偶然通過;假瀏覽器之案另驗每個 context 同時開著之頁數至多為 1。

### 其他
- Playwright 之 `waitForFunction` 對回傳 Promise 者只等其落定,不看解析後之值;所回傳之 handle 則是解析後之值,故可另判一次而不必改寫使用端之函數。
- 掛在外部 Promise 上之回呼無法移除。要不保留呼叫端之物件,回呼須為模組層獨立函數、只持有可清空之小物件;寫在流程函數內之箭頭函數會連同整個作用域一起被留住(連不用任何變數之 `() => {}` 亦然,實測 `funRetry` 所回傳者因此保留全部選項)。同類站點為「凡使用端可回傳 Promise 之回調」,修一處時一併盤點。以 `WeakRef` 加強制回收驗證,另以堆積量對照。
- w-playwright 之啟動失敗原錯誤只交其 `opt.funLog`(label `launch-error`、`hook-error`);給它一個只收這兩種之函數即可取得,未給則無從得知。
- 真瀏覽器之測試檔要對修前版先紅時,以 `registerHooks` 之 `load` 只把 `src/WHtml2png.mjs` 之內容換成修前版,其餘模組與自帶 Chrome 之快取沿用現行者,不必為鏡像重解 421MB。

## 2026-12-30 fb1927(寫檔錯誤之代碼、URL 物件、診斷三鍵、啟動前之拒絕)

- **同一個失敗有兩個錯誤物件時,先分清誰定代碼、誰給細節**:wsemi 之 `error` 帶其所定之代碼(上層資料夾之位置被檔案占用為 `ENOTDIR`),`cause` 為 Node 原錯誤(同一情形可為 `EEXIST`)。原以「`cause` 優先」取一個物件兼作兩用,對外之代碼與「該檔已存在」之分支都看錯了對象。兩者分開傳(`{ err, cause }`)即不會混用。
- **夾具要直接對到規格所說之情形**:原測試以「檔案之下再一層」擋住資料夾,該情形兩個物件之代碼相同,且斷言只要求 `E[A-Z]+`,故一直為綠。改為直接指向既有之檔案並釘住代碼,修前即紅。以寬鬆樣式比對代碼之斷言,先問是不是不知道該是哪一個。
- **檢測之值即使用之值**:檢測讀 `v.href` 而使用時以模板字串轉換,走的是 `toString`,兩者可不同;存取器前後兩次讀得之值也可不同。讀一次記下,檢測與使用都用它。
- **以打包產物為入口之依賴,改其 `src/` 內之狀態沒有作用**:w-playwright 之 `main` 為 `dist/`,測試匯入其 `src/_pw.mjs` 改版本狀態時,被測物用的是另一份。改以子行程於載入前改寫其所讀之 `playwright-core/package.json`(CJS 快取為同一物件),即走到真正之版本檢查,不需替身。
- **「沒有原錯誤可記」不等於「不必記」**:啟動前即被拒絕者(環境變數、版本不符、登入守門)w-playwright 不另交原錯誤,原因此沒有任何紀錄;該拒絕之錯誤本身即是細節。
