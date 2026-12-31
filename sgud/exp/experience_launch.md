# 累積經驗:審計、供檔、建置與啟動瀏覽器

本檔為 `experience.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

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
