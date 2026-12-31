# 狀態

本檔記當前已開發功能之最新狀態(只記現況;過程見 `sgud/exp/experience.md`)。規則見 `sgud/rule/rulebook.md`。

- 最近一次更新(hz2055,2026-12-31,晚於 1.0.139):關頁與逾時同時完成者不牽連同一瀏覽器之其他呼叫(R17 第 4 點);選項之存取器或 `browser-close-start` 之回呼內呼叫 `WHtml2png.close()` 者,該次即中止、底層只關閉一次(R12);頁面函式庫讀取失敗不快取,訊息經 `opt.funLog`;相對路徑於呼叫當時定案(R24);產生器函數不收為 `funPageWait`(R18 第 4 點)。行為變更見 `rulebook_known.md`。
- 最近一次驗證(hz2055):全套 38 個測試檔 783 passing、0 failing;修前紅 26 案,22 處改回舊寫法 21 處轉紅、1 處等價;mutcheck 200 項(抽樣 200/201)殺 186,存活 13(補案轉被殺 8、等價 5)、逾時 1(重跑轉被殺);標準圖與出圖之程式未動;eslint 0。
- 歷輪紀錄:`sgud/state/state_rounds_2026.md`。

## 功能現況

| 功能 | 狀態 | 規則 | 測試檔 |
|---|---|---|---|
| HTML 轉 PNG(single/alive 兩模式、重試、錯誤字串) | 完成 | R1、R6、R7、R12 | `unit-WHtml2png`、`unit-render`、`unit-alive`、`unit-pageError`、`unit-errors`、`unit-localRes`、`unit-docExample`(JSDoc 範例) |
| alive 之常駐瀏覽器:瀏覽器層錯誤不論是否還有重試次數皆作廢、使用中者不中斷、斷線清閒置計時器、`close()` 後不再啟動或開頁並立即結束等待重試者(含於選項之存取器、`browser-close-start` 之回呼內呼叫者) | 完成(回呼內之 `close()` 為 2026-12-31 hz2055) | R12、R17、R20 | `unit-aliveFake`、`unit-closeReentry`(假瀏覽器)、`unit-alive`、`unit-ctxLimit` |
| alive 之 context 同時只供一個呼叫使用(截圖不受他呼叫之頁面影響);上限為常數 8(各 `scale` 合計,不開放選項,定案),逐出最久未用者;使用中者待釋放後才關;觀察事件 `context-evict`、頁面流程跳出時於 `finally` 關頁並釋放(R20 第 4 點)、`await` 世代之建立後比對世代(R20 第 5 點) | 完成(獨占租用為 2026-12-30 hp1975) | R25、R20、R12 | `unit-ctxExclusive`、`unit-tile`(真 chrome)、`unit-ctxLimit`、`unit-timeoutFake`、`unit-diagSteps`(假瀏覽器) |
| 寬高與縮放之輸入檢查(先驗有效數值、無效者用預設〔縮放為 3,定案〕,再取整;縮放不取整);尺寸上限(模組常數:寬 100000、高 65536、縮放 1000、寬×縮放與高×縮放各 500000、寬×高×縮放² 1e8;逾者固定訊息、不回顯輸入、不啟動瀏覽器) | 完成 | R21 | `unit-inputCheck`、`unit-sizeLimit`(假瀏覽器＋真 chrome 恰等於上限) |
| `opt.executablePath` 無效時之固定訊息(不回顯輸入) | 完成 | R22 | `unit-inputCheck`、`api-ensureBins`、`unit-errors` |
| 各步驟失敗之固定訊息(`<步驟> failed (<錯誤類別>[ <code>])`;錯誤摘要經 wsemi `getDiag`;原錯誤只經 `opt.funLog`,未給者 console 只印固定詞彙;截圖與 `page.close()` 皆失敗時 reject 不含後者之原錯誤;凡啟動失敗皆恰記錄一則,含啟動前即被拒絕者;寫檔失敗之代碼取 wsemi 所定者) | 完成(啟動前之拒絕與寫檔之代碼為 2026-12-30 fb1927) | R23、R5 | `unit-diagScreenshot`、`unit-diagSteps`(假瀏覽器)、`unit-wpwLaunch`(子行程) |
| 單次出圖允許時長 `opt.timeout`(每次嘗試;逾時分頁面層/瀏覽器層,限時關閉,確認歸屬後樹狀強制結束;未給或非預期輸入視為未給,流程與修前相同)與觀察回調 `opt.onTrace`;`closeBrowser` 於限時競賽後移除 `disconnected` 監聽(R17 第 6 點);逾時後放開使用端之 Promise(R17 第 7 點);逾時當下頁面已由原流程關閉者不關瀏覽器(R17 第 4 點) | 完成(第 7 點之放開為 2026-12-30 hp1975;第 4 點之判定時點為 2026-12-31 hz2055) | R17、R12 | `unit-timeoutFake`、`unit-closeReentry`(假瀏覽器＋假時鐘)、`unit-timeout`(真 chrome)、`unit-urlDetach` |
| 頁面完成之判定(載入返回後等 `load` 與靜止窗,才檢查頁面錯誤、`funPageWait`、截圖;不依機器負載);`rejectOnPageError: true` 而 60 秒內未 `load`(`no-load`)者該次失敗並依 `retry` 重試(R18 第 3 點之例外;未給或非 `true` 者維持出圖);`funPageWait` 以(解析後之)值為真為完成,可為非同步函數,產生器函數視為無效(R18 第 4 點) | 完成(`funPageWait` 之非同步為 2026-12-30 hp1975,產生器為 2026-12-31 hz2055) | R18、R7 | `unit-pageSettleFake`、`unit-pageNoLoad`(假瀏覽器＋假時鐘)、`unit-pageSettle`(真 chrome,頁內同步阻塞)、`unit-pageWaitFake`、`unit-pageWait`(真 chrome)、`unit-dist`;真 chrome 斷言頁內效果之案經 `test/tools/settledRun.mjs`(`unit-settledRun`) |
| 頁面函式庫(lodash、wsemi)本機供應;檔案讀不到者該次由 CDN 載入並經診斷出口通知,不快取失敗,有缺之 context 用畢即關 | 完成(讀不到之處置為 2026-12-31 hz2055) | R11、R23 | `unit-cdnLibs`、`unit-libRoutes`(假瀏覽器) |
| 瀏覽器一律經 w-playwright 啟動(唯一啟動點 `launchBrowser`;守門之 `--disable-features` 恰一串;啟動失敗 `[code] 說明`;不直接依賴 playwright／playwright-core) | 完成 | R19、R8 | `unit-wpwLaunch`(替身)、`api-ensureBins`(`next()` 真啟動)、`unit-dist`(dist 經 w-playwright) |
| 套件自帶 chrome 經 `ensureBins`(wsemi `fsEnsureBins`,檔案組 `chrome`,釘選提交 `bf41fac5…`)取得;`opt.executablePath` 優先 | 完成(2026-10-29) | R2、R10、R14、R16 | `api-ensureBins`、`unit-binManifest`、`unit-dist` |
| UMD 建置(dist;`toolg/gDistRollup.mjs` 以 `'./src'`、`'./dist'` 相對 cwd,依 dspec〈自有套件之發布與建置腳本〉;external 為 Node 內建＋`w-playwright`) | 完成(2026-11-02 改回標準寫法;2026-11-13 external 改 `w-playwright`) | R4、R8、R19 | `unit-dist`(副本＋指定 cwd 執行 toolg)、`unit-binManifest`、`unit-wpwLaunch`(globals/external 文字檢查) |
| 平台限制(未給 executablePath 時限 Windows) | 完成 | R15 | `unit-errors` |
| 選項經 wsemi `getOptReader` 讀取:一般之鍵(含 `onTrace`、`logDetail`、`funLog`)給了而無效用預設(`opt.debug` 時警告),`executablePath`、`fdHtml`、`fdErr` 給了而無效即拒;`retry` 只收 1~4294967295;stylesHead/scriptsHead 網址以屬性值逸出;全部選項於呼叫當下一次讀完;四個陣列鍵任一元素無效即整個鍵改用 `[]`、空白元素略過;`fdHtml`／`fdErr` 含空白或 Windows 保留名之路徑段即拒;三個路徑鍵之相對路徑於呼叫當下轉為絕對 | 完成(快照、元素規則與路徑段為晚於 1.0.135;診斷三鍵之警告與 `URL` 物件之 `href` 為 2026-12-30 fb1927;路徑定案為 2026-12-31 hz2055) | R24、R1、R22 | `unit-optRead`、`unit-optSnapshot`、`unit-buildHtml`、`unit-cwdSwitch`(子行程) |
| 失敗後是否再試由呼叫端判定 `opt.funRetry`(恰回傳 `false` 即以該次之失敗結束) | 完成(2026-12-30 hp1975) | R26、R24 | `unit-funRetry`、`unit-optRead`、`unit-optSnapshot` |

- 外部執行檔:`bin/chrome/portable.zip.001`~`008`(入 git、不入 npm 包)、`bin/manifest.json`(1 組 107 檔,421,065,985 位元組;組識別 `732088aa8aeb2be51a145a68b27b0fa247c111141a08f5437fef9af02977e797`)。主幹已無 `chrome/`(`git ls-files chrome` 為 0 檔)。
- 對外入口:`WHtml2png`(default)、`WHtml2png.close`、`WHtml2png.ensureBins`;深層匯入 `src/ensureBins.mjs`。已移除:`src/autoDownloadFiles.mjs`、`src/downloadFiles.mjs`、`src/chromeManifest.mjs`、`src/fileLock.mjs`、`scripts/install.mjs`、`W_HTML2PNG_CHROME_DIR`、`W_HTML2PNG_SKIP_DOWNLOAD`。

## 已知缺口與待辦

- (hp1762)刪除 html 暫存檔仍為 `fsIsFile` 加 `fs.unlinkSync`,不改用 wsemi `fsDeleteFile`:後者拒絕刪除連結,而本套件須刪除被換成連結之暫存檔(R5;回饋 #16);wsemi 提供刪除連結本身之選項後再改。
- (h2p1105 mutcheck)導覽、載入 60 秒常數之變異於測試時限內不可觀察,未補案(`funPageWait` 之 60 秒與輪詢 200ms 已由 `unit-pageWaitFake` 以假時鐘釘住,hp1975)。
- repo 內 `dist/w-html2png.umd.js` 仍為舊建置(`require('playwright-core')`),發布流程依現行 src 重產後即為 `require('w-playwright')`;`unit-dist` 以現行 src 建置之副本驗證。
- 下游 w-hc2png 之測試深層匯入 `w-html2png/src/autoDownloadFiles.mjs`(已移除),須於連動時改用 `ensureBins`(主控通報;本套件不改他套件)。
- `unit-render`「execJsPost string literal with plain is verbatim」於修前 HEAD 副本懸置 180 秒 1 次(2026-11-03,無壓力全套 5 次中 1 次),根因未定位,推測為 Chrome 卡住;修後 5 次全套與 4 輪壓力未見。
- 頁面完成之判定(R18)已知限制見帳本:窗外非同步須 `funPageWait`;`setTimeout` 被頁面換掉者每次多等 60 秒。
- 截圖不受他呼叫影響(R25)已知限制:網頁內容自行於截圖期間開關分頁(`window.open` 後隨即關閉)者仍在同一視窗,不在保證內。
- `opt.timeout`(R17)已知限制:歸屬確認為「pid 出自本瀏覽器自身 CDP 連線 + 仍連線」,不含作業系統層行程身分(Node 無法持有行程控制代碼);尚無頁面即關閉本呼叫所用瀏覽器(`timeout` 須涵蓋最壞啟動與開頁時間,否則牽連 alive 並發呼叫);`WHtml2png.close()`/閒置關閉對曾給 `timeout` 之世代限時並可強制結束,其結果不回傳不通知;計時不含 `ensureBins`。暫停真 chrome 之實測證據(renderer/主程序,Python ctypes 暫停)見主控任務 20261103132311 之〈h2p60-修正報告〉,不入套件測試(須作業系統層行程暫停,Node 無跨平台 API)。w-hc2png 連動(#61)由主控另派,本套件不動。
- `dist/`、`docs/`:2026-11-02 已依 `script.txt` 重產(`dist/` 與提交版逐位元組相同,`docs/` 僅 8 頁之產生時間行異動);repo 內產物與現行 `src/` 一致,正式重產由發布流程執行。
- (h2p1079)極端負載(負載試驗模式 A:每個 node 行程每秒阻塞 400ms＋6 個壓力行程,頁面載入連續數分鐘逾 60 秒)下,改經 `settledRun` 之案仍以「前提不成立:3 次皆未於 60 秒內載入」明示失敗(非受測性質之反例);模式 B 下 0 紅。接受此明示失敗,不為測試另設可調之載入上限(主控 2026-12-30 定案)。
- (h2p1079 第二次外審,測試改寫之餘項;皆不致假綠,未修):①`settledRun` 前提成立而該次拋錯即判紅,`load` 後截圖逾產品 60 秒上限(環境)亦判紅;②`unit-dist` 之 dist 側前提(`retry: 1`,自行判定)未排除 `no-timer`(主執行緒於負載下卡住亦會得之);③預設前提要求每次嘗試皆有 `page-settled`,於 `waitPageSettled` 前即拋錯之缺陷會以「前提不成立」之訊息失敗(仍紅,訊息歸因不準);④single 模式每次嘗試含冷啟動,t 可逾 100 秒而 4 個時長皆不成立(明示失敗);⑤常駐模式首個帶 `timeout` 之呼叫可能落在瀏覽器層步驟而關閉暖機之世代,其後時長改為冷啟動。
- (h2p1105)`settledRun` 已套用至 `unit-pageError`、`unit-pageSettle`、`unit-render`、`unit-WHtml2png`、`unit-alive`、`unit-localRes`、`api-ensureBins` 之頁內效果與出圖案(裁示 8a;未套之案與理由見 `sgud/rule/rulebook_page.md` R18〈測試寫法〉),前提改為每次嘗試皆 `load`;負載試驗(修前鏡像對工作樹,X、Y 兩組)之腳本已備於工作區之暫存夾(不入版控),由主控執行,結果未出。
- 現況(2026-12-15,wsemi 1.9.114;未發布): `src/ensureBins.mjs` 只把使用端之 `opt` 以 `callerOpt` 交給 wsemi `fsEnsureBins`,由 wsemi 一處檢測(非一般物件或不可讀即以 `E_ARG` 拒收,只取自有屬性、每鍵讀一次,不收 `pkgRoot`、`floatingManifestUrl`),本套件不自行解構.測試 `test/unit-ensureBinsOpt.test.mjs`(4 案).
- (h2p1105)尺寸上限內之極端組合(接近 1e8 像素)需數 GB 記憶體、高度近 65536 者載入數秒;上限以本機 Chrome 138 無頭實測訂定,換 Chrome 版本或機器時以 R21 規則 2 之量測重驗。
- `test/unit-binManifest.test.mjs` 「should not pack external executables…」不再要求 `sgud/` 不入 npm 包(專案 `CLAUDE.md`:2026-11-01 起隨 npm 包發布;工作樹中 `.npmignore` 已不列 `sgud`〔主控未提交之批次改動〕)。
