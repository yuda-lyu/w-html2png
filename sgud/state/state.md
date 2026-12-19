# 狀態

本檔記當前已開發功能之最新狀態(只記現況;過程見 `sgud/exp/experience.md`)。規則見 `sgud/rule/rulebook.md`。

- 最近一次更新:2026-12-19(hp1365,晚於 1.0.128:選項讀取改經 wsemi `getOptReader`〔R24:`retry` 上界、`executablePath` 非字串與 `fdHtml`／`fdErr` 無效值改為拒絕〕、網址屬性值逸出〔R1〕、改用 wsemi 之 `fsIsFile`／`genErr`／`iseint`／`fsReadJson`／`htmlEncode`;寫錯誤檔與刪 html 暫存檔不改用 wsemi〔其會遮去原錯誤,R23 須交原錯誤〕;`version`、`dist/`、`docs/`、`script.txt` 未動,不新增依賴;待主控複審發布)。前次:2026-12-12(h2p1105:尺寸上限〔R21 規則 2,裁示 3c〕、其餘步驟之固定訊息〔R23 規則 4,裁示 4a〕、`rejectOnPageError` 而 `no-load` 視為失敗〔R18 第 3 點,裁示 6b〕、settledRun 之前提以事件判定〔裁示 8a〕、R20 第 4/5 點與 R17 第 6 點收尾、帳本拆為 `rulebook_<類型>.md`;外審 F1〔建立因關閉而失敗〕已修;`version`、`dist/`、`docs/`、`script.txt` 未動,不新增依賴;待主控複審發布)。前前次:2026-12-12(h2p1079:alive 世代之 context 快取上限〔R20〕、寬高與縮放先驗有效數值再取整〔R21〕、`opt.executablePath` 無效時之固定訊息〔R22〕、截圖失敗之固定訊息與診斷出口〔R23〕、`closeBrowser` 收到 `disconnected` 即視為已關閉〔R17 第 6 點〕;`version`、`dist/`、`docs/`、`script.txt` 未動,不新增依賴;待主控複審發布)。前次:2026-11-13(pm-h2p:瀏覽器改經自有套件 w-playwright 啟動,規則 R19;`package.json` 相依 `playwright-core` → `w-playwright ^1.0.1`)。
- 最近一次驗證(hp1365,2026-12-19):全套 `npm test` 連跑 3 次各 580 passing;eslint 0;mutcheck 改動行 159/198 轉紅,補案後存活皆處置(10 個等價);唯一下游套件之全套兩版各 108 passing。
- 2026-11-18 跟跑 wsemi 1.9.64(V20):離線缺檔(`E_OFFLINE_MISSING`)之訊息不再含路徑與 sha256,`api-ensureBins` 之 T6 兩案與字串案改驗 `err.missing[]`(含 `bundle.files[]` 逐成員、分割、鏡像欄位),`WHtml2png()` 之字串改為只含組名與「呼叫 `ensureBins()` 讀 `err.missing[]`」之固定說明,README〈外部執行檔〉已補放置位置之讀法全套 `npm test` 300 passing / 0 failing(修前 297 passing + 3 failing);包裝之 2 式變異(字串夾帶快取路徑、改回透傳)皆被〈rejects with the string "[code] message" …〉殺。
- 最近一次驗證(h2p1105,2026-12-12):全套 `mocha --parallel "test/*.test.mjs"` 兩次各 489 passing／0 failing／0 pending(動工前 HEAD 384);各項之修前紅:`unit-sizeLimit` 18、`unit-diagSteps` 27、`unit-pageNoLoad` 6、`unit-ctxLimit`(R20⑤)與 `unit-timeoutFake`(R17⑥)各 1,外審 F1 之新案 1;mutcheck(`src/WHtml2png.mjs` 改動行,子集 `--test-cmd`,抽樣 201/475)killed 117/200、存活 45、逾時 38,經補案與重跑(以涵蓋之測試檔、全套或 `--no-parallel --bail`)後 83 列:補案或重跑被殺 48、等價 17(附可重跑之證據)、範圍外未補案 18(皆僅縮排之既有行:14 列為不可觀察之 60 秒／200ms 常數,4 列為既有邏輯之缺口 M095、M096、M097、M178,見待辦);F1 修正行另以 `--at` 11 變異全數被殺。負載試驗之腳本交主控執行(只驗 `--dry`)。報告為主控任務 20261212183800 之〈h2p1105-修正報告〉。
- 前次驗證(h2p1079,2026-12-12):全套 `mocha --parallel "test/*.test.mjs"` 兩次各 384 passing／0 failing(修前 HEAD 300);本輪 4 檔(`unit-ctxLimit` 8、`unit-inputCheck` 61、`unit-diagScreenshot` 12、`unit-timeoutFake` 77)於修前 src 紅 56 案;mutcheck(`src/WHtml2png.mjs` 改動行,153 變異)killed 148(含補案後重跑 21/21)、等價 5、存活未處置 0;236／183 與頁內等待卡住案之測試改寫(`settledRun`、`runStuck`;第 3 版為第二次外審後:前提判逾時當下之步驟且涵蓋每次嘗試、並發案先驗 B 之前提)後全套兩次各 384 passing／0 failing／0 pending,其自訂變異 4 個(訊息步驟固定、頁面錯誤檢查失效、永不 `load`、頁內等待一律 `error`)於第 2、3 版各重跑皆被殺。負載試驗(5 個相關檔＋探測,每輪取獨佔鎖;模式 A＝每個 node 行程每秒阻塞 400ms＋6 個壓力行程、模式 B＝每 3 秒阻塞 1.5 秒):377 之關閉判定修前 24 次中 7 次誤判未關閉 → 修後 30 次 0;頁內等待卡住 4 案修前 16 案次中 7 紅 → 修後(第 2 版)12 案次 0;236／183 之 7 案於模式 B 修前修後皆 0 紅,模式 A 修前 14 案次中 5 紅(誤導性之斷言失敗)→ 修後 21 案次中 5 紅(皆為明示之「前提不成立:3 次皆未於 60 秒內載入」,第 2 版之最後一輪 0 紅;見待辦)。報告為主控任務 20261212061451 之〈h2p1079-修正報告〉。
- 前次驗證(pm-h2p,2026-11-13,`W_PLAYWRIGHT_LOGON_GUARD=1`):全套 `mocha --parallel --jobs 4 "test/*.test.mjs"` 見報告(錯誤密碼次數全程 0 → 0);`unit-timeoutFake`＋`unit-pageSettleFake`＋`unit-wpwLaunch` 連跑 5 次 5/5(各 120 案);變異 3/3 被擊殺;testa、testb 重出與基準圖 base64 逐字相同。報告為主控任務 20261113103344 之〈pm-h2p-修正報告〉。
- 前次驗證(h2p236,2026-11-03):`npm test` 連跑 5 次 5/5 全綠(284 案,同時段 `w-web-perm`、`w-web-sso` 佔另兩鎖位);`unit-pageSettleFake` 36、`unit-pageSettle` 21;22 個變異全數被擊殺;7 個壓力行程之負載試驗各 4 輪,有競態失敗之輪數:修前 HEAD 4、h2p60 3、修後 0(輪數偏少,獨佔鎖排隊所致,報告為主控任務 20261103132311 之〈h2p236-修正報告〉);PNG sha256 七項與假瀏覽器呼叫序列 14 情境與修前相同;alive 每次出圖中位 622 → 708ms。
- 前次驗證(h2p60,2026-11-03):`unit-timeoutFake` 71 案同檔連跑 10 次 10/10 通過、`unit-timeout`(真 chrome)8/8、全套 `mocha --parallel "test/*.test.mjs"` 227 案(6 次中 4 次全綠;2 次僅 `unit-pageError`「page errors are retried according to retry」偶發紅,單檔重跑 10/10 綠,該競態已由 h2p236 修正);22 個變異全數被擊殺;未給 `timeout` 時假瀏覽器呼叫序列 14 情境與修前逐字相同、真 chrome 出圖 PNG sha256 7 項與修前相同;暫停真 chrome(renderer/主程序)實測見報告。前次驗證:2026-11-02 於套件根依 `script.txt` 實跑 `cleanFolder` → jsdoc → `gDistRollup`:`dist/` 兩檔與改前逐位元組相同(`w-html2png.umd.js` 113,784 位元組、`.map` 148,588 位元組),`docs/` 37 檔僅 8 個頁面之產生時間行不同;全套 `npm test`(mocha --parallel,11 檔)結果見主控任務 20261102075126 之〈h2p267-修正報告〉。前次:2026-10-29 全套綠,見主控任務 20261028054319 之〈bin-html2png-修正報告〉。

## 功能現況

| 功能 | 狀態 | 規則 | 測試檔 |
|---|---|---|---|
| HTML 轉 PNG(single/alive 兩模式、重試、錯誤字串) | 完成 | R1、R6、R7、R12 | `unit-WHtml2png`、`unit-render`、`unit-alive`、`unit-pageError`、`unit-errors`、`unit-localRes` |
| alive 世代之 context 快取上限(常數 8,逐出最久未用者;使用中者待釋放後才關;觀察事件 `context-evict`;逾上限之 reject 為固定訊息)、頁面流程跳出時於 `finally` 關頁並釋放(R20 第 4 點)、`await` 世代之建立後比對世代(R20 第 5 點) | 完成(2026-12-12 h2p1079;h2p1105 收尾④⑤,待主控複審發布) | R20、R12 | `unit-ctxLimit`、`unit-timeoutFake`、`unit-diagSteps`(假瀏覽器) |
| 寬高與縮放之輸入檢查(先驗有效數值、無效者用預設,再取整;縮放不取整);尺寸上限(模組常數:寬 100000、高 65536、縮放 1000、寬×縮放與高×縮放各 500000、寬×高×縮放² 1e8;逾者固定訊息、不回顯輸入、不啟動瀏覽器) | 完成(上限為 2026-12-12 h2p1105,裁示 3c;待主控複審發布) | R21 | `unit-inputCheck`、`unit-sizeLimit`(假瀏覽器＋真 chrome 恰等於上限) |
| `opt.executablePath` 無效時之固定訊息(不回顯輸入) | 完成(2026-12-12,待主控複審發布) | R22 | `unit-inputCheck`、`api-ensureBins`、`unit-errors` |
| 各步驟失敗之固定訊息(`<步驟> failed (<錯誤類別>[ <code>])`;錯誤摘要經 wsemi `getDiag`;原錯誤只經 `opt.funLog`,未給者 console 只印固定詞彙;截圖與 `page.close()` 皆失敗時 reject 不含後者之原錯誤) | 完成(截圖為 h2p1079;其餘 20 站為 2026-12-12 h2p1105,裁示 4a;待主控複審發布) | R23 | `unit-diagScreenshot`、`unit-diagSteps`(假瀏覽器) |
| 單次出圖允許時長 `opt.timeout`(每次嘗試;逾時分頁面層/瀏覽器層,限時關閉,確認歸屬後樹狀強制結束;未給或非預期輸入視為未給,流程與修前相同)與觀察回調 `opt.onTrace`;`closeBrowser` 於限時競賽後移除 `disconnected` 監聽(R17 第 6 點) | 完成(2026-11-03;第 6 點收尾為 2026-12-12 h2p1105;待主控複審發布) | R17、R12 | `unit-timeoutFake`(假瀏覽器＋假時鐘)、`unit-timeout`(真 chrome) |
| 頁面完成之判定(載入返回後等 `load` 與靜止窗,才檢查頁面錯誤、`funPageWait`、截圖;不依機器負載);`rejectOnPageError: true` 而 60 秒內未 `load`(`no-load`)者該次失敗並依 `retry` 重試(R18 第 3 點之例外;未給或非 `true` 者維持出圖) | 完成(2026-11-03;`no-load` 之例外為 2026-12-12 h2p1105,裁示 6b;待主控複審發布) | R18、R7 | `unit-pageSettleFake`、`unit-pageNoLoad`(假瀏覽器＋假時鐘)、`unit-pageSettle`(真 chrome,頁內同步阻塞)、`unit-dist`;真 chrome 斷言頁內效果之案經 `test/tools/settledRun.mjs`(`unit-settledRun`) |
| 頁面函式庫(lodash、wsemi)本機供應 | 完成 | R11 | `unit-cdnLibs` |
| 瀏覽器一律經 w-playwright 啟動(唯一啟動點 `launchBrowser`;守門之 `--disable-features` 恰一串;啟動失敗 `[code] 說明`;不直接依賴 playwright／playwright-core) | 完成(2026-11-13,待主控複審發布) | R19、R8 | `unit-wpwLaunch`(替身)、`api-ensureBins`(`next()` 真啟動)、`unit-dist`(dist 經 w-playwright) |
| 套件自帶 chrome 經 `ensureBins`(wsemi `fsEnsureBins`,檔案組 `chrome`,釘選提交 `bf41fac5…`)取得;`opt.executablePath` 優先 | 完成(2026-10-29) | R2、R10、R14、R16 | `api-ensureBins`、`unit-binManifest`、`unit-dist` |
| UMD 建置(dist;`toolg/gDistRollup.mjs` 以 `'./src'`、`'./dist'` 相對 cwd,依 dspec〈自有套件之發布與建置腳本〉;external 為 Node 內建＋`w-playwright`) | 完成(2026-11-02 改回標準寫法;2026-11-13 external 改 `w-playwright`) | R4、R8、R19 | `unit-dist`(副本＋指定 cwd 執行 toolg)、`unit-binManifest`、`unit-wpwLaunch`(globals/external 文字檢查) |
| 平台限制(未給 executablePath 時限 Windows) | 完成 | R15 | `unit-errors` |
| 選項經 wsemi `getOptReader` 讀取:一般之鍵給了而無效用預設(`opt.debug` 時警告),`executablePath`、`fdHtml`、`fdErr` 給了而無效即拒;`retry` 只收 1~4294967295;stylesHead/scriptsHead 網址以屬性值逸出 | 完成(晚於 1.0.128,待主控複審發布) | R24、R1、R22 | `unit-optRead`、`unit-buildHtml` |

- 外部執行檔:`bin/chrome/portable.zip.001`~`008`(入 git、不入 npm 包)、`bin/manifest.json`(1 組 107 檔,421,065,985 位元組;組識別 `732088aa8aeb2be51a145a68b27b0fa247c111141a08f5437fef9af02977e797`)。主幹 `chrome/`:2026-12-12 查得 `git ls-files chrome` 仍列 9 檔(與 R10 之「恆為 0」不符,見待辦)。
- 對外入口:`WHtml2png`(default)、`WHtml2png.close`、`WHtml2png.ensureBins`;深層匯入 `src/ensureBins.mjs`。已移除:`src/autoDownloadFiles.mjs`、`src/downloadFiles.mjs`、`src/chromeManifest.mjs`、`src/fileLock.mjs`、`scripts/install.mjs`、`W_HTML2PNG_CHROME_DIR`、`W_HTML2PNG_SKIP_DOWNLOAD`。

## 已知缺口與待辦

- (h2p1105 mutcheck)僅縮排之既有行之存活變異 4 個未補案:M095(等待 `funGetUrl` 期間 `close()` 之 `aborted by WHtml2png.close()` 一處,全套仍存活,原因未查明)、M096/M097(`funGetUrl` 逾時後才返回之 `cancelled` 觀察事件無案)、M178(alive 頁面層失敗而 `retry` > 1 時不重啟瀏覽器〔R12〕無案;可以 `cfg.fail` 之函數使截圖只失敗一次、斷言啟動 1 次)。另 14 個為導覽/載入 60 秒與輪詢 200ms 常數之變異,測試時限內不可觀察。
- repo 內 `dist/w-html2png.umd.js` 仍為舊建置(`require('playwright-core')`),發布流程依現行 src 重產後即為 `require('w-playwright')`;`unit-dist` 以現行 src 建置之副本驗證。
- 啟動失敗之訊息不含 Playwright 原錯誤(R19 已知限制①);是否開放 w-playwright 之 `funLog`(如寫入 `opt.writeError` 之錯誤檔)待裁示。
- 下游 w-hc2png 之測試深層匯入 `w-html2png/src/autoDownloadFiles.mjs`(已移除),須於連動時改用 `ensureBins`(主控通報;本套件不改他套件)。
- 1.0.53 以前之版本自主幹 `chrome/` 下載,主幹移除後新環境首次使用得 HTTP 404(待主控／使用者裁示;比照 dspec S2 之 w-dwload-dlp)。
- `unit-render`「execJsPost string literal with plain is verbatim」於修前 HEAD 副本懸置 180 秒 1 次(2026-11-03,無壓力全套 5 次中 1 次),根因未定位,推測為 Chrome 卡住;修後 5 次全套與 4 輪壓力未見。
- 頁面完成之判定(R18)已知限制見帳本:窗外非同步須 `funPageWait`;`setTimeout` 被頁面換掉者每次多等 60 秒。
- `opt.timeout`(R17)已知限制:歸屬確認為「pid 出自本瀏覽器自身 CDP 連線 + 仍連線」,不含作業系統層行程身分(Node 無法持有行程控制代碼);尚無頁面即關閉本呼叫所用瀏覽器(`timeout` 須涵蓋最壞啟動與開頁時間,否則牽連 alive 並發呼叫);`WHtml2png.close()`/閒置關閉對曾給 `timeout` 之世代限時並可強制結束,其結果不回傳不通知;計時不含 `ensureBins`。暫停真 chrome 之實測證據(renderer/主程序,Python ctypes 暫停)見主控任務 20261103132311 之〈h2p60-修正報告〉,不入套件測試(須作業系統層行程暫停,Node 無跨平台 API)。w-hc2png 連動(#61)由主控另派,本套件不動。
- `dist/`、`docs/`:2026-11-02 已依 `script.txt` 重產(`dist/` 與提交版逐位元組相同,`docs/` 僅 8 頁之產生時間行異動);repo 內產物與現行 `src/` 一致,正式重產由發布流程執行。
- (h2p1079)縮放(`scale`)亦依 K3 處置(無效者用預設 3)為本輪擴充解讀,待主控確認;context 上限為常數 8,未開放為選項。
- (h2p1079)`git ls-files chrome` 於 HEAD 列 9 檔(最後異動提交 5ebfb11),與 R10 之「恆為 0」及前述「主幹已無 `chrome/`」不符;本輪未處置,待主控裁示。
- (h2p1079)極端負載(負載試驗模式 A:每個 node 行程每秒阻塞 400ms＋6 個壓力行程,頁面載入連續數分鐘逾 60 秒)下,改經 `settledRun` 之案仍以「前提不成立:3 次皆未於 60 秒內載入」明示失敗(非受測性質之反例);模式 B 下 0 紅。接受此明示失敗、或為測試另設可調之載入上限,待裁示。
- (h2p1079 第二次外審,測試改寫之餘項;皆不致假綠,未修):①`settledRun` 前提成立而該次拋錯即判紅,`load` 後截圖逾產品 60 秒上限(環境)亦判紅;②`unit-dist` 之 dist 側前提(`retry: 1`,自行判定)未排除 `no-timer`(主執行緒於負載下卡住亦會得之);③預設前提要求每次嘗試皆有 `page-settled`,於 `waitPageSettled` 前即拋錯之缺陷會以「前提不成立」之訊息失敗(仍紅,訊息歸因不準);④single 模式每次嘗試含冷啟動,t 可逾 100 秒而 4 個時長皆不成立(明示失敗);⑤常駐模式首個帶 `timeout` 之呼叫可能落在瀏覽器層步驟而關閉暖機之世代,其後時長改為冷啟動。
- (h2p1105)`settledRun` 已套用至 `unit-pageError`、`unit-pageSettle`、`unit-render`、`unit-WHtml2png`、`unit-alive`、`unit-localRes`、`api-ensureBins` 之頁內效果與出圖案(裁示 8a;未套之案與理由見 `sgud/rule/rulebook_page.md` R18〈測試寫法〉),前提改為每次嘗試皆 `load`;負載試驗(修前鏡像對工作樹,X、Y 兩組)之腳本已備於工作區之暫存夾(不入版控),由主控執行,結果未出。
- 現況(2026-12-15,wsemi 1.9.114;未發布): `src/ensureBins.mjs` 只把使用端之 `opt` 以 `callerOpt` 交給 wsemi `fsEnsureBins`,由 wsemi 一處檢測(非一般物件或不可讀即以 `E_ARG` 拒收,只取自有屬性、每鍵讀一次,不收 `pkgRoot`、`floatingManifestUrl`),本套件不自行解構.測試 `test/unit-ensureBinsOpt.test.mjs`(4 案).
- (h2p1105)尺寸上限內之極端組合(接近 1e8 像素)需數 GB 記憶體、高度近 65536 者載入數秒;上限以本機 Chrome 138 無頭實測訂定,換 Chrome 版本或機器時以 R21 規則 2 之量測重驗。
- `test/unit-binManifest.test.mjs` 「should not pack external executables…」不再要求 `sgud/` 不入 npm 包(專案 `CLAUDE.md`:2026-11-01 起隨 npm 包發布;工作樹中 `.npmignore` 已不列 `sgud`〔主控未提交之批次改動〕)。
