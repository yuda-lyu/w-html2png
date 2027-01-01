# 規則帳本:錯誤與診斷出口

本檔自 `rulebook.md` 抽出(2026-12-12 h2p1105,只搬移,節號與標題不變);帳本之說明與各檔索引見 `rulebook.md`。

## 規則

### R5 回傳結果物件之 fs 函式一律檢查回傳
- wsemi `fsRenameFolder`/`fsDeleteFolder`/`fsDeleteFile`/`fsCreateFolder`/`fsCreateFile`/`fsWriteText` 回傳 `{error}` 不拋錯;本套件呼叫處須檢查,或改用會拋錯之 `fs` API 並處理。
- 2026-12-29 hp1762 起寫檔改用 wsemi:html 暫存檔用 `fsCreateFile`(排他建立)、錯誤檔用 `fsWriteText`;其 `error` 不含路徑,Node 原錯誤附於不可列舉之 `cause`。`fsErr` 回傳 `{ err, cause }`:對外之類型與代碼及分支之判定一律取 `err`(即 `error`,代碼由 wsemi 定);`cause` 只作診斷出口之細節(R23),沒有者同 `err`(2026-12-30 fb1927)。兩者之代碼可不同:上層資料夾之位置被檔案占用時,`error.code` 為 `ENOTDIR` 而 `cause.code` 可為 `EEXIST`。
- html 暫存檔之路徑於寫入**之前**登記(`fpHtml`、`c.fpHtml`),寫到一半失敗者亦由收尾刪除;`err.code` 為 `EEXIST` 者(該檔本身已存在)為他人之檔,取消登記而不刪除。錯誤檔為留存之輸出,寫到一半者不刪(刻意不套)。
- 刪除 html 暫存檔不用 `fsDeleteFile`(刻意不套):該函數拒絕刪除連結,而暫存檔於 `funGetUrl` 期間被換成連結時須刪除該連結(不動其目標;`test/unit-optRead.test.mjs`「funGetUrl 之 html 暫存檔被換成連結 -> 仍刪除」),改用者該案轉紅。保留 `fsIsFile` 加 `fs.unlinkSync`。
- 盤點:Grep `fs(RenameFolder|DeleteFolder|DeleteFile|CreateFolder|CreateFile|WriteText)\(` 於 `src/` 2 筆(`fsWriteText` 於 `writeErrFile`、`fsCreateFile` 於 `exec`),皆經 `fsErr` 檢查;Grep `fs\.(writeFileSync|mkdirSync|unlinkSync)` 於 `src/WHtml2png.mjs` 只有 `removeHtml` 之 `unlinkSync` 1 筆(JSDoc 範例之 `writeFileSync` 2 筆除外)。
- 測試:`test/unit-errors.test.mjs`、`test/unit-diagSteps.test.mjs`(寫到一半失敗、`EEXIST`、同時進行之兩次呼叫各用自己之暫存檔、`fdHtml` 與 `fdErr` 直接指向既有之檔案、寫檔之步驟自身拋錯、交給 `funGetUrl` 之檔案內容)。

### R6 錯誤:reject 一律為字串,保留原因,去除 ANSI(D-5)
- 對外 reject 一律字串。取字一律經 `errToMsg`:以 wsemi `getErrorMessage`(不給選項)取值——`Error` 與帶 `message` 之物件取其 `message`,訊息為空者取 `cause`,一般物件為 JSON;再以 Node `util` 之 `stripVTControlCharacters` 去除終端控制碼;兩步之後沒有內容者為 `unknown error`(2027-01-01 gt2142)。寫錯誤檔失敗不得覆蓋原因;重試迴圈不得因 exec 例外而讀 undefined。
- 「保留原因」之例外(2026-12-12 h2p1079,dspec〈輸入參數之檢測機制〉V20、〈診斷輸出與遮罩〉D2/D3):`opt.executablePath` 無效之訊息不回顯輸入值(R22);`page.screenshot()` 失敗以固定訊息 reject,原錯誤只交 `opt.funLog`(R23)。2026-12-12 h2p1105(裁示 4a)起其餘步驟(`browser.newContext()`、`context.newPage()`、`page.setViewportSize()`、`page.goto()`/`page.setContent()`、`funPageWait`、`page.close()`、`release()`、寫 `funGetUrl` 之 html 暫存檔)同樣以固定訊息 reject(R23 規則 4);保留原訊息者只剩使用端之內容:`opt.funGetUrl` 拋出之錯誤與頁面錯誤(R7),皆遮罩憑證(D2、D3)。
- 單一擁有者:`src/errToMsg.mjs`;他處不自行取 `message` 或去控制碼。已知限制(來自 Node 之函數):`U+009B` 後接一般文字、`ESC 7` 後之首字會多去數個字元,未終止之 OSC 序列大量重複時耗時隨長度平方增加(Playwright 之呼叫紀錄只含色碼)。
- 盤點:Grep `throw new Error|Promise\.reject\(` 於 `src/WHtml2png.mjs`,對外路徑皆經 `errToMsg`。
- 測試:`test/unit-errors.test.mjs`(`errToMsg` 4 案)、`test/unit-diagSteps.test.mjs`(`funGetUrl` 拋出不是 `Error` 之值)。

### R22 `opt.executablePath` 無效之訊息不回顯輸入值(2026-12-12 h2p1079)
- 依據:dspec〈輸入參數之檢測機制〉V19(`invalid <名稱>: must be <描述>`)、V20(不回顯值)。
- 規則:給了而非既有檔案(不存在、為資料夾)時 reject 固定字串 `invalid opt.executablePath: must be an existing file`,不含所給之路徑,且不啟動瀏覽器。給了而非字串者於更早之 `rd.strict` 以 `invalid opt.executablePath: must be a string` 拒絕(R24,2026-12-19 起;原靜默改用自帶瀏覽器)。
- 盤點:Grep `invalid opt\.executablePath` 於 `src/` 3 筆(`WHtml2png.mjs` 之固定字串 1 筆、JSDoc 2 筆;「must be a string」之字串由 wsemi 組出,只見於 JSDoc);Grep `\$\{executablePath\}` 於 `src/` 須 0 筆。
- 測試:`test/unit-inputCheck.test.mjs`(不存在／資料夾兩案,訊息全等且不含路徑內之標記字串、替身未被呼叫)、`test/api-ensureBins.test.mjs`(給 `executablePath` 不取組之案)、`test/unit-errors.test.mjs`(訊息含 `invalid opt.executablePath`)。

### R23 截圖失敗之診斷出口:固定訊息 reject,原錯誤只交 `opt.funLog`(2026-12-12 h2p1079)
- 依據:dspec〈診斷輸出與遮罩〉D1(經 wsemi `getDiag` 單一實作)、D2(預設只輸出安全摘要,細節經 `opt.funLog`)、D3(對外錯誤值遮憑證)。
- 規則(`exec` 之截圖步驟):`page.screenshot()` 拋錯而非被放棄之嘗試(`c.cancelled`)時,①經 `diag`(`getDiag(opt, { safeKeys: ['step', 'attempt'] })`)輸出 label `w-html2png: page.screenshot() failed`、安全摘要 `{ step, attempt, errType[, errCode] }`、細節為原錯誤(wsemi 遮罩憑證後之副本)、等級 `warn`;②拋出 `page.screenshot() failed (<errType>[ <errCode>])`,經 `earrs` 成為 `page.screenshot() failed (Error) in fun(page)\n`;錯誤檔(`opt.writeError`)內容同 reject。`opt.funLog` 有給時只交給它(不寫 console);未給時 `console.warn(label, safe)`;`opt.logDetail` 為 true 時改為 `console.warn(label, 遮罩後之細節)`(以細節取代安全摘要)。重試時每次嘗試各輸出一次;已逾時被放棄之嘗試(`c.cancelled`)其後之截圖錯誤不輸出、不改變已決定之逾時訊息。③截圖步驟呼叫 `page.screenshot({ timeout: 60 * 1000 })`(Playwright 之單步逾時延長為 60 秒;修前既有,本輪以測試釘住)。
- 盤點(h2p1079 時):Grep `getDiag\(` 於 `src/` 1 筆;Grep `diag\('` 於 `src/` 只在截圖步驟(1 筆)。h2p1105 後之盤點見規則 4。
- 已知限制(h2p1079 時;h2p1105 已依裁示 4a 收尾,見規則 4):`context.newPage()`、`page.close()`(截圖失敗而 `page.close()` 亦失敗時,其原錯誤併入同一 reject 字串)、`fun(page)` 之其他步驟(`setViewportSize`、`goto`、`setContent`、`waitForFunction`、`funPageWait`)、`release()`、`strategy.acquire`(`newContext`/`routeLibs`)之 Playwright 原錯誤仍原樣轉回;使用者函數(`funGetUrl`、`funPageWait`)之錯誤為使用端自己之內容,是否同改另議。
- 規則 4(2026-12-12 h2p1105,裁示 4a:同類站點一併改為固定訊息):
  - 機制(單一擁有者 `src/WHtml2png.mjs`):模組層 `fixedSet`(WeakSet)登記本套件以固定詞彙組成之錯誤(`fixedErr(msg)`;不含外來值,exec 原樣轉回);`stepMap`(WeakMap)登記「步驟名＋原錯誤」之待轉錯誤(`stepErr(step, cause)`,供 strategy 內之 `browser.newContext()` 失敗於 exec 才轉);`core` 內 `failed(c, step, err)` 為唯一之轉換:未被放棄(`!c.cancelled`)時 `diag('w-html2png: <step> failed', { step, attempt, errType[, errCode] }, () => err, 'warn')`,回傳 `fixedErr('<step> failed (<errType>[ <errCode>])')`;`toFixed(c, step, err)`:固定詞彙原樣、待轉者以其步驟轉、其餘以 `step` 轉。判定只查 WeakSet／WeakMap,不讀錯誤物件之屬性。
  - 站點全集(reject 之一行為 `<訊息> in <anchor>`):

    | 站點 | 修前之 reject | 修後之 reject | 測試(`test/unit-diagSteps.test.mjs`) |
    |---|---|---|---|
    | single/alive `browser.newContext()`(含 `routeLibs`) | 原錯誤 `in strategy.acquire` | `browser.newContext() failed (Error) in strategy.acquire` | newContext、route 兩案 × 兩模式 |
    | `context.newPage()` | 原錯誤 | `context.newPage() failed (Error) in context.newPage()` | newPage × 兩模式 |
    | `page.setViewportSize()` | 原錯誤 `in fun(page)` | `page.setViewportSize() failed (Error) in fun(page)` | × 兩模式 |
    | `page.setContent()`/`page.goto()`(`funGetUrl` 時) | 原錯誤 | `page.setContent() failed …`/`page.goto() failed … in fun(page)` | × 兩模式 |
    | `waitForFunction`(`funPageWait`) | 原錯誤 | `funPageWait failed (Error) in fun(page)` | × 兩模式 |
    | `page.screenshot()` | 固定(h2p1079) | 不變 | × 兩模式(兩案修前即綠) |
    | `page.close()` | 原錯誤 | `page.close() failed (Error) in page.close()` | × 兩模式;截圖＋關頁皆失敗:兩行皆固定、不含原錯誤 |
    | single `release()`(關瀏覽器) | 原錯誤 | `release() failed (Error) in release()` | single |
    | 寫 `funGetUrl` 之 html 暫存檔 | Node 原錯誤(含路徑) | `write html file for funGetUrl failed (Error E<code>) in write html file for funGetUrl` | 以檔案擋住資料夾 |
    | `opt.funGetUrl` 回傳非空字串與 `null` 以外之值(2026-12-29 hp1762) | `page.goto()` 之失敗(瀏覽器已啟動) | `invalid return of opt.funGetUrl: must be a non-empty string or null in funGetUrl(fpHtml)`(以 `fixedErr` 登記;不啟動瀏覽器、不回顯所回傳之值) | 7 種無效值各一案、`null` 改以 `setContent` 載入 |
    | 寫錯誤檔(`opt.writeError`)失敗之附記 | `can not write error file <原錯誤>` | `can not write error file (Error E<code>)`(exec 與逾時處置兩處) | exec、逾時兩案 |
    | 刪 html 暫存檔失敗之錯誤檔內容 | 原錯誤 | `can not delete html[whweb_<id>.html] (Error EPERM)`,diag `step: 'delete html file'` | `fs.unlinkSync` 替身 |
    | exec 外層 catch(`page.on` 拋錯等) | 原錯誤 `in exec` | `exec failed (Error) in exec`;頁面已關、single 瀏覽器已關、alive context 已釋放(R20 第 4 點) | 兩模式 |
    | proc 之 `.catch`(exec 全攔截,防禦性) | 原錯誤 | `exec failed (<errType>[ <errCode>])`,diag `w-html2png: exec failed` | 不可達(讀碼) |
    | 常駐瀏覽器已關閉(`getContext` 兩處＋await 後＋建立因關閉而失敗) | 固定(await 後未查;建立因關閉而失敗者為 `browser.newContext()` 之原錯誤) | `resident browser has been closed`(以 `fixedErr` 登記;建立因關閉而失敗者不交診斷、不標世代,外審 h2p1105 F1) | `unit-ctxLimit`(R20⑤ 閘門放行、建立因關閉而失敗、啟動中與取 pid 中 `close()`) |
    | 啟動失敗 `[code] 說明`(w-playwright) | 固定 | 不變(以 `fixedErr` 登記) | `unit-wpwLaunch` |
    | 取不到自帶 chrome `[code] 說明`(wsemi) | 固定詞彙 | wsemi 附於錯誤之 `rejectText`(2026-12-31 hz2055;本套件自拋之 `E_MANIFEST` 沒有該欄,以錯誤碼與訊息組成;錯誤碼亦無者以 `E_ENSURE_BINS` 代之) | `api-ensureBins`、`unit-bundledChrome` |
    | `opt.funGetUrl` 拋出 | 原錯誤 | 原訊息(使用端內容,D2),經 `diag.err` 遮罩憑證 | 帳密遮罩案 |
    | 頁面錯誤(R7) | 原訊息 | 原訊息(使用端內容),經 `diag.err` 遮罩憑證 | 帳密遮罩案 |
    | 輸入檢查(R21、R22、`html`) | 固定 | 固定 | `unit-sizeLimit`、`unit-inputCheck` |
    | `waitPageSettled`、alive 之 `release()`(`use--`) | 不拋 | 不拋 | — |

  - 寫檔二站之細節取自 wsemi 結果物件之 `cause`,類型與代碼取自其 `error`(R5;`failed` 之第 4 參數即細節,未給者同第 3 參數);`EEXIST` 者無 `cause`,`funLog` 之細節為 wsemi 之固定訊息(帶 `code`)。
  - 盤點:Grep `diag\(` 於 `src/` 5 筆(`failed`、`writeErrFile`、`removeHtml`、頁面函式庫讀不到〔`onLibFail`,R11;不是失敗,不 reject〕、proc 之 `.catch`);Grep `failed\(c|toFixed\(c` 於 `src/` 為上表各站點;Grep `errToMsg\(err\)|\$\{err\}` 於 `exec` 之 `earrs.push` 須 0 筆。
  - 預設(未給 `opt.funLog`)時每個失敗之步驟皆 `console.warn(label, safe)`(h2p1079 只截圖一處);重試時每次嘗試各一次;已被逾時放棄之嘗試不輸出。
  - 測試:`test/unit-diagSteps.test.mjs`(60 案,2026-12-31 hz2055;fb1927 時 57 案、hp1762 時 43 案、h2p1105 時 29 案;假瀏覽器 `cfg.fail` 依步驟注入含假憑證、假路徑、協定字樣之錯誤〔`FAKE_STEP_ERROR`〕:reject 全等固定訊息且不含任一字樣、`funLog` 恰一次且 safe 全等 `{ step, attempt: 1, errType }`、detail 含原錯誤而網址帳密已遮、console 無輸出);修前以 HEAD 之 src 跑:27 紅 2 綠(綠者為 h2p1079 已改之截圖兩案)。
- 規則 5(2026-12-30 hp1975,主控定案):**啟動失敗之原錯誤**亦經同一診斷出口交出。
  - 機制:`launchBrowser` 傳給 w-playwright 之 `funLog` 只收 `launch-error`、`hook-error` 之細節,登記於模組層 `launchCauses`(WeakMap:固定詞彙錯誤 → 原錯誤);沒有交出細節者(環境變數、版本不符、登入守門等啟動前即拒者)登記 w-playwright 之錯誤本身(2026-12-30 fb1927),故凡啟動失敗皆恰有一則;`toFixed` 遇已登記者以 `failed(c, 'launch browser', 原錯誤)` 輸出(label `w-html2png: launch browser failed`),reject 仍為 `[code] 說明`。
  - alive 之並發呼叫共用一次啟動者,各呼叫各交自己之 `opt.funLog` 一次。未給 `opt.funLog` 者 `console.warn` 只印標籤與安全摘要。逾時後才失敗之啟動不輸出(`c.cancelled`)。
  - 盤點:Grep `launchCauses` 於 `src/`:定義、`launchBrowser` 之登記、`toFixed` 之查詢(其餘為註解)。
  - 測試:`test/unit-diagSteps.test.mjs`(兩模式 × 有無 `funLog`、啟動後之掛鉤失敗、啟動前即被拒〔`E_ENV`〕、並發共用一次啟動、逾時後才失敗)、`test/unit-wpwLaunch.test.mjs`(子行程:`E_LOGON_GUARD`、`E_PW_VERSION`)。
- 測試:`test/unit-diagScreenshot.test.mjs`(假瀏覽器之截圖錯誤含假憑證、假路徑、協定字樣:single/alive 之 reject 全等固定訊息且不含任一字樣;`funLog` 恰一次、label／safe 全等、detail 含原錯誤而網址帳密已遮;未給 `funLog` 時 console 恰一筆 `['warn', label, safe]`;錯誤檔同 reject;`retry: 2` 之兩次嘗試各一次;截圖成功時兩者皆無輸出且截圖選項為 `{ timeout: 60000 }`;`logDetail: true` 而未給 `funLog` 時 console 恰一筆 `['warn', label, 細節]`(以細節取代安全摘要)、細節含原錯誤而網址帳密已遮、reject 仍為固定訊息;已逾時被放棄之嘗試其後截圖失敗時 reject 仍為逾時訊息、`funLog` 與 console 皆無輸出;共用語料〔wsemi 之診斷語料,dspec D5〕之 wire 案中適用本站路徑之 4 案 T07(字串)、K09(含憑證鍵之物件)、P01(存取器屬性不得被執行)、C01(系統錯誤碼 `ECONNREFUSED`／`EAI_AGAIN`／`E2BIG`)經真實截圖呼叫點:細節經語料之 `verify` 判定、reject 為 `page.screenshot() failed (<errType>[ <errCode>]) in fun(page)` 且不含語料之秘密字樣;其餘 19 案以已登錄之秘密來源為前提〔T01、K01、V02、E01、E07、S07、O01;本站未宣告〕、依宣告之 `codes`／`types`〔C14〕、餵入含外來鍵之安全摘要〔O15;本站之安全摘要由程式以固定鍵組成〕或測本站未用之函數〔`maskDiagErr` 之 R01～R12 6 案、`genDiagFunLog` 之 A01／A07／A11、`getDiagSecrets` 之 U22〕,不適用)。

### R26 失敗後是否再試可由呼叫端判定:`opt.funRetry`(2026-12-30 hp1975,使用端回饋)
- 來源:呼叫端已知再試也不會成功之失敗(如頁面內判定內容錯誤),原須等完全部重試才得到拒絕。
- 規則(單一擁有者 `src/WHtml2png.mjs` 之 `isGiveUp`,於 `proc` 判定是否為最後一次處呼叫):
  1. **形式**:`opt.funRetry(err, { attempt, retry })`,同步呼叫;`err` 為該次若即刻結束時之 reject 字串(對外之訊息,不含 Playwright 或檔案系統之原錯誤與路徑),`attempt` 為剛失敗者之次序(自 1 起),`retry` 為總次數。
  2. **恰回傳 `false`** 才停止:立即以該次之失敗 reject,不等 5 秒。其他值(含 Promise、`0`、`undefined`)與拋錯皆視為繼續重試;回傳之 Promise 被拒絕者忽略。
  3. **不詢問**:沒有剩餘次數、已被 `WHtml2png.close()` 中止、出圖成功。是否已中止於詢問當下重判(作廢之 `browser-close-start` 回呼內可能呼叫 `close()`;2026-12-31 hz2055)。
  4. **不影響收尾**:逾時之處置(R17)與瀏覽器層錯誤之作廢(R12)皆於詢問之前執行,不論回傳為何;回呼內隨即再出圖者因此不取用故障之瀏覽器。回傳之 Promise 只經模組層之 `dropPm`(wsemi `pm2resolve`),永不完成者亦不保留該次呼叫之內容(R17 第 7 點)。
  5. 未給或非函數者與原行為相同(次數與間隔)。
- 名稱:自有套件之既有寫法不一(wsemi `pmRetry` 之 `shouldRetry(r, n)`、w-conver-hapi 之 `canRetry`),無共同慣例,依本套件回調皆以 `fun` 起首之寫法命名。
- 盤點:Grep `isGiveUp\(` 於 `src/` 1 筆(`proc`);Grep `funRetry\(` 於 `src/` 之呼叫 1 筆(`isGiveUp`)。
- 測試:`test/unit-funRetry.test.mjs`(假瀏覽器＋假時鐘);R24 之無效值與快照見 `unit-optRead`、`unit-optSnapshot`;已中止者不詢問見 `unit-closeReentry`。
