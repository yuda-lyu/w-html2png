# 累積經驗:時限、頁面完成之判定與負載

本檔為 `experience.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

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
