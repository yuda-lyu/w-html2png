# 規則帳本:已知限制與破壞性/行為變更紀錄

本檔自 `rulebook.md` 抽出(2026-12-12 h2p1105,只搬移,節號與標題不變);帳本之說明與各檔索引見 `rulebook.md`。

## 已知限制

- 未給 `funGetUrl` 時以 `setContent`(about:blank)載入,html 內本機 `file://` 與相對路徑資源不會載入(審計 p09 實測);須用 data URL 或給 `funGetUrl`。
- 首次取得 chrome:下載約 198MB(8 分割)、解出 421MB;每個行程首次使用時校驗 107 檔(雜湊 421MB,約 0.5 秒,負載高時數秒)。
- Node 被強制終止時 Chrome 行程樹可能成孤兒(playwright 只靠 exit handler)。
- 下載使用 Node 全域 fetch,預設不讀 HTTP(S)_PROXY(Node 24 可設 `NODE_USE_ENV_PROXY=1`)。
- 解壓依賴 Windows 內建 `%SystemRoot%\System32\tar.exe`(bsdtar)。
- alive 之「瀏覽器層錯誤→作廢本世代→重試或下一次呼叫成功」路徑以假瀏覽器測試(`test/unit-aliveFake.test.mjs`),未以殺 chrome 行程之方式實測(會干擾平行之其他測試)。


## 破壞性/行為變更紀錄

- (gt2142,2027-01-01,晚於 1.0.140)reject 字串之取字改用 wsemi `getErrorMessage`、去控制碼改用 Node 之 `stripVTControlCharacters`(R6):只有拋出之值不是 `Error` 或字串、訊息為空、含色碼以外之控制碼者不同;見 README〈Breaking changes〉。
- (hz2055,2026-12-31,晚於 1.0.139)①`html` 無效之訊息改為 `invalid html: must be a non-empty string`(R21);②取不到自帶 Chrome 之字串改取 wsemi 之 `rejectText`:離線缺檔者之說明文字不同,下載失敗者由多行改為一行,其餘逐字相同(R23;以各類錯誤 20 例新舊逐字比對);③`funPageWait` 為產生器函數者視同給了非函數(R18);④`executablePath`、`fdHtml`、`fdErr` 之相對路徑於呼叫當時定案(R24);⑤頁面函式庫讀不到者不快取,通知改經診斷出口且每次嘗試皆通知,有缺之 context 不重用(R11);⑥讀取選項期間與 `browser-close-start` 回呼內之 `WHtml2png.close()`(R12 第 5、6 點、R26);⑦關頁與逾時同時完成者不關閉常駐瀏覽器(R17 第 4 點)。有效輸入之輸出圖不變。
- (fb1927,2026-12-30,晚於 1.0.138)①`opt.fdHtml`、`opt.fdErr` 指向既有之檔案時,對外之代碼為 `ENOTDIR`(原為 `EEXIST`;R5);②`stylesHead`、`scriptsHead` 之 `URL` 物件以檢測時讀得之 `href` 插入(原再字串化;R24);③`opt.debug` 為 `true` 時,`onTrace`、`logDetail`、`funLog` 型別不對者各警告一次(原不警告;R24);④啟動前即被拒絕之啟動失敗亦記錄一則(原不記錄;R23 規則 5);⑤`fdHtml`、`fdErr` 之上層資料夾名稱含無效字元者於入口即拒(隨 wsemi 1.9.132;R24).
- (hp1975,2026-12-30,晚於 1.0.137)①alive 同時進行之呼叫各用各的 context,其間不再共用 cookie 與快取;同時出圖偶爾得到重複拼貼之圖已修正(R25);②`opt.funPageWait` 給非同步函數者以解析後之值判定完成,沒有回傳真值者 60 秒後失敗(原為 Promise 落定即視為完成;R18 第 4 點);③啟動失敗之原錯誤交 `opt.funLog`,未給者多一則 `console.warn`(只含標籤與安全摘要),reject 不變(R23 規則 5);④新增 `opt.funRetry`(R26),未給者不變。
- (hp1762,2026-12-29,晚於 1.0.135)①四個陣列鍵含任一無效元素時整個鍵改用 `[]`,空白元素略過(原字串化後插入,或以 `TypeError` 之原訊息 reject;R24);②`opt.funGetUrl` 回傳非空字串與 `null` 以外之值時以固定訊息歸因於 `funGetUrl` 且不啟動瀏覽器(R23);③`opt.fdHtml`、`opt.fdErr` 於 Windows 上含保留名或以點、空白結尾之路徑段時 reject(R24);④alive 之瀏覽器層錯誤不論是否還有重試次數皆作廢該瀏覽器,且不再中斷使用中之其他呼叫(R12);⑤`WHtml2png.close()` 使等待重試者立即結束而保留原錯誤,於 `onTrace` 回呼內呼叫者亦不再啟動瀏覽器或開頁(R12);⑥`opt` 於呼叫當下一次讀完(R24);⑦html 暫存檔寫到一半失敗者亦刪除(R5);⑧頁面已關閉後才逾時者不重複關閉、不發 `page-close` 事件(R17);⑨常駐瀏覽器斷線時清除閒置計時器(R12);⑩html 暫存檔遇 `EEXIST` 時 `opt.funLog` 之細節改為 wsemi 之固定訊息,代碼與對外訊息不變。有效輸入之輸出圖不變;公開簽章不變。README〈Notes〉〈Breaking changes〉。
- (hp1365,2026-12-19)①`opt.executablePath` 給了非字串改為 reject(原靜默用自帶瀏覽器);②`opt.fdHtml`、`opt.fdErr` 給了無效值改為 reject(原靜默改預設並寫入工作目錄);③`opt` 只讀一般物件之自有屬性,非一般物件之 `opt` 讀安全相關之鍵時 reject;④`retry` 只收 1~4294967295 之整數或其字串,`Infinity`、`'1e999'`、十六進位字串、超界值改用預設 3(原成為極大次數);⑤stylesHead/scriptsHead 網址以屬性值逸出(原直接置入);⑥強制結束瀏覽器之 `taskkill` 逾時即一併終止(原放任續跑);⑦新增 `opt.debug`。有效輸入之輸出圖不變;公開簽章不變。R24;README〈Notes〉〈Breaking changes〉。
- (h2p1105,2026-12-12)①`width`、`height`、`scale` 與其組合有上限(R21 規則 2):超過者於啟動瀏覽器前 reject `invalid <名稱>: must be at most <上限>`,不再得 Playwright 之原錯誤或卡至逾時;②截圖以外之各步驟失敗亦以固定訊息 `<步驟> failed (<errType>[ <errCode>]) in <anchor>` reject,原錯誤只交 `opt.funLog`;未給 `opt.funLog` 時每個失敗之步驟皆 `console.warn(label, safe)`;寫錯誤檔、刪 html 暫存檔失敗之附記只含錯誤類型與代碼(R23 規則 4);③`opt.rejectOnPageError: true` 時限時內未 `load` 之頁面視為該次失敗(`waitPageSettled failed (no-load)`),依 `retry` 重試(R18 規則 3);未給者不變;④alive 之 context 釋放與頁面補關改於 `finally`、`getContext` 於建 context 後再比對世代(R20 已知限制④⑤收尾);⑤限時後一律移除斷線監聽(R17 規則 6)。有效輸入之輸出圖不變;公開簽章不變。README〈Notes〉〈頁面完成之判定〉〈尺寸上限〉〈Breaking changes〉。
- (h2p1079,2026-12-12)①alive 之 context 快取上限 8,逐出最久未用者(R20;`onTrace` 新增 `context-evict`);②`width`、`height`、`scale` 非預期之輸入改取預設(700、400、3),不再 reject(R21;原 `width is not a number`、`width <= 0` 等 6 種訊息移除);③`opt.executablePath` 無效之訊息改為固定字串,不含路徑(R22);④截圖失敗以固定訊息 reject,原錯誤只交新增之 `opt.funLog`(新增 `opt.logDetail`;R23);⑤逾時處置之 `browser-close` 於關閉期間斷線即為 `closed: true`(R17 規則 6)。有效輸入之輸出圖不變。README〈Notes〉。
- (pm-h2p,2026-11-13)瀏覽器改經 w-playwright 啟動(R19):相依 `playwright-core` → `w-playwright`;啟動參數多一串 `--disable-features=<Playwright 預設>,AutofillAiWalletPrivatePasses`(取代 Playwright 自帶之一串);啟動失敗之訊息改為 `[code] 固定詞彙`(如 `[E_LAUNCH] browser launch failed`),不含 Playwright 原錯誤;`PWDEBUG`(inspector)、`SELENIUM_REMOTE_URL` 有值即啟動失敗;`W_PLAYWRIGHT_LOGON_GUARD=1` 時啟動前讀錯誤密碼次數。自帶 Chrome 138 之出圖與基準圖 base64 逐字相同。README〈瀏覽器之啟動(w-playwright)〉〈Breaking changes〉。
- (h2p236,2026-11-03)載入後一律等 `load` 與靜止窗(R18):每次出圖約多 `load` 與最後一次請求結束之間的時間;負載下原本會漏判之頁面錯誤改為失敗、原本空白或未完成之圖改為完整;永不 `load` 之頁面最多多等 60 秒(仍出圖);步驟名新增 `waitPageSettled`、`onTrace` 新增 `page-settled`。靜態頁面之 PNG 位元組不變。

- (實作 run03,2026-10-16)見主控任務 20261014075905 之〈run03-修正報告〉之行為變更清單。
- (bin-html2png,2026-10-29)見 README〈Breaking changes〉與主控任務 20261028054319 之〈bin-html2png-修正報告〉:chrome 改經 `ensureBins`(快取 `bin-cache/`)、移除舊位置查找、`W_HTML2PNG_CHROME_DIR`、`W_HTML2PNG_SKIP_DOWNLOAD`、`postinstall`、`src/autoDownloadFiles.mjs` 等與主幹 `chrome/`;取不到 chrome 之字串改為 `[錯誤碼] 說明`。
