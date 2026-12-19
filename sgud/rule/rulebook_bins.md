# 規則帳本:Chrome 之取得與外部執行檔

本檔自 `rulebook.md` 抽出(2026-12-12 h2p1105,只搬移,節號與標題不變);帳本之說明與各檔索引見 `rulebook.md`。

## 規則

### R2 Chrome 取得:`opt.executablePath` 優先,否則經 `ensureBins` 取檔案組 chrome(R16);與 cwd 無關、永不寫入 cwd
- 順序:`opt.executablePath`(給了即不取組)> `src/WHtml2png.mjs` 之 `getBundledChrome` → `ensureBins()` → `r.bundles.chrome.files` 中唯一符合 `portable/App/Chrome-bin/<版本>/chrome.exe` 者(版本由清單決定,不寫死;非恰一個 → `E_MANIFEST`)。取不到時 reject 字串 `[錯誤碼] 說明`。**離線缺檔(`E_OFFLINE_MISSING`)之訊息不帶路徑與 sha256**(規格 O3、T6、輸入參數檢測 V20,2026-11-18):`ensureBins()` 之 Error 訊息只含組名與準備方法,組資料夾、逐成員(`bundle.files[]`:`path`、`sha256`、`size`、`missing`、`cachePath`、`mirrorPath`)與各分割(`bundle.archives[].parts[]`)見 `err.missing[]`;`WHtml2png()` 之字串(無結構欄位)由 `getBundledChrome` 之接收處改為 `[E_OFFLINE_MISSING] offline: chrome is not in the cache or the mirror; …call ensureBins() … read the err.missing[]…` 之固定說明(`src/WHtml2png.mjs`),其他錯誤碼沿用 wsemi 之訊息。對應測試:`test/api-ensureBins.test.mjs` T6 兩案(斷言 `err.missing[]` 逐成員、分割與鏡像欄位,且訊息不含組資料夾、成員路徑、sha256)與〈rejects with the string "[code] message"〉(字串不含路徑與 sha256,並以 `WHtml2png.ensureBins()` 之 `err.missing[]` 驗放置位置)。
- 無舊位置查找、無套件專屬環境變數(原則 14,2026-10-29 移除 `W_HTML2PNG_CHROME_DIR`、`W_HTML2PNG_SKIP_DOWNLOAD` 與 `chrome/portable` 三處舊位置)。
- 套件根之推導只在 `src/pkgRoot.mjs`(單一擁有者),`ensureBins.mjs`(清單與預設快取之基準)與函式庫供應(`libRoutes.mjs`)共用。
- 頂層不得宣告 `__filename`/`__dirname`(R4)。
- 盤點:Grep `path\.resolve\(\s*['"]|process\.cwd\(` 於 `src/` 須 0 筆;Grep `W_HTML2PNG_|chrome/portable|autoDownloadFiles|@deprecated` 於 `src/` 須 0 筆。`WHtml2png.mjs` 之 fdHtml/fdErr 預設 `./_convertTemp`(使用者工作輸出,場景 A)為刻意。
- 測試:`test/api-ensureBins.test.mjs`(describe〈WHtml2png gets chrome through ensureBins〉:攔截全域 fetch,並以 w-playwright 之 `setBrowserTypeForTest` 包裝其 BrowserType〔記錄後 `next()` 真啟動,R19〕,斷言未給 executablePath 時所啟動者為組內 chrome.exe、給了則不取組、取不到時之字串)、`test/unit-binManifest.test.mjs`(src 不含舊位置／舊環境變數／自寫下載)、`test/unit-bundledChrome.test.mjs`(假套件根:組內 `chrome.exe` 非恰一個之 `E_MANIFEST`;缺檔訊息列各缺檔組名)。

### R3 首次下載跨行程安全(2026-10-29 廢止)
- 自寫之鎖檔、隔離夾、完成標記、負快取已隨 `src/downloadFiles.mjs`、`src/fileLock.mjs` 移除;下載、校驗、併發與跨行程安全由 wsemi `fsEnsureBins`(暫存夾＋逐檔校驗＋整組原子更名)負責,見 R16。舊規則全文見 git 歷史(提交 bf41fac 之本檔)。

### R10 Chrome 分片之存放(2026-10-29 改寫,原 D-4 之「`chrome/` 永不刪改」依原則 14 廢止)
- 分割只在 `bin/chrome/portable.zip.001`~`008`(入 git、不入 npm 包);主幹之 `chrome/` 已移除。`bin/manifest.json` 釘選含分割之提交(`bf41fac5f3e4698e21f05388aea3ec4dfece93e7`),由 `toolg/genBinManifest.mjs --commit <提交>` 產生,不手寫。
- 舊版之下載來源:1.0.54~1.0.56 釘 `5ebfb11f…`(不受影響);1.0.53 以前自主幹 `chrome/` 下載,主幹移除後新環境得 HTTP 404(已列報告〈待裁示〉,比照 dspec S2 之 w-dwload-dlp 裁定)。
- 換 Chrome 版本時依 dspec U1:替換 `bin/chrome/` 分割 → 提交並推 → `genBinManifest --commit <該提交>` → 測試(M4)→ 發布;`include` 只取 `portable/App/Chrome-bin/`(排除 `.url`)。
- `.gitignore` 列 `/chrome/`(他機 pull 後殘留之未追蹤 `chrome/portable/` 仍被忽略)、`/bin-cache/`;`.npmignore` 仍列 `chrome`(同理,不使殘留入包)。
- 盤點:`git ls-files bin` 恆為 8 個分割＋`bin/manifest.json`;`git ls-files chrome` 恆為 0。
- 測試:`test/unit-binManifest.test.mjs`(清單形狀、分割與組合之雜湊＝實檔、釘選提交之位元組＝工作樹、npm 包無分割)。

### R13 安裝完成與清掃(2026-10-29 廢止)
- 完成標記、擁有標記、`.dl-*`/`.old-*`/`.lock-*` 之清掃隨自寫下載一併移除;快取之完整性改為每行程首次逐檔校驗(R16、dspec D4)。`src/` 寫檔站點全集見 R5。`toolg/gDistRollup.mjs` 依 dspec〈自有套件之發布與建置腳本〉(見 R8;原「清空 `dist/` 之路徑以腳本位置推導」於 2026-11-02 撤)。

### R14 安裝時不下載(2026-10-29 改寫;原「postinstall 與執行期同一函式」廢止)
- `package.json` 無 `postinstall`/`install`/`preinstall`;`scripts/install.mjs` 已移除(dspec D1)。
- 測試:`test/unit-binManifest.test.mjs`(should not download in postinstall)。

### R16 外部執行檔:制式規格(dspec)之本套件落地(2026-10-29 bin-html2png)
- 依據:主控之跨套件規格(dspec)〈外部執行檔之存放下載校驗與離線〉(§2 存放、§3 M1~M6、§4 下載快取、§5 離線、§6 E2、§8 測試);本節只記本套件之落點,規則本文以 dspec 為準。本套件為 A 類(主控帳本 G10)、釘選模式、單一檔案組 `chrome`。
- 套件端只做三件事(E2):①清單 `bin/manifest.json`(頂層 `bundles:[{ name:'chrome', archives:[{ parts:8, assembled, extract:{ files:107 } }] }]`,由 `toolg/genBinManifest.mjs` 產生);②`src/ensureBins.mjs` 轉呼叫 wsemi(≥1.9.30)`fsEnsureBins('bin/manifest.json', { ...opt, pkgRoot: getFdPkg() })`,丟棄 `floatingManifestUrl`;③以靜態屬性 `WHtml2png.ensureBins` 匯出(主檔只 default 匯出,維持 UMD 形態)。不得自寫下載、快取、鏡像、校驗、組合、解壓(相依已移除 `w-zip`)。
- 組之內容:只取 `portable/App/Chrome-bin/`(排除中文名 `.url`);2026-10-29 實證 portable 之啟動器與 `App/AppInfo`、`App/DefaultData` 用不到(以組內 `Chrome-bin/138.0.7204.97/chrome.exe` 出圖與舊 portable 逐像素相同、對基準圖差 0)。
- 環境變數只有 `W_BIN_CACHE`、`W_BIN_MIRROR`、`W_BIN_OFFLINE`(由 fsEnsureBins 讀取);預設快取 `<套件根>/bin-cache/<組識別>/`。
- 忽略規則:`.npmignore` 列 `/bin/*`、`!/bin/manifest.json`、`/bin-cache/`、`/test/_tmp/`;`.gitignore` 列 `/bin-cache/`;`.gitattributes` 為 `bin/** binary`。
- 盤點指令:主控之外部執行檔盤點工具 `scan-bins.mjs --only w-html2png`(應 OK);`npm pack --dry-run --json` 之 `bin/` 只有 `bin/manifest.json`;Grep `fsDownloadFile(?!Verify)|fsMergeFiles|w-zip|raw\.githubusercontent|fetch\(` 於 `src/` 須 0 筆。
- 測試對應(§8):T1、T2、M4、D1、E2 → `test/unit-binManifest.test.mjs`;T3(真組 421MB 一案)、T3~T7(同形假組)、D3 與 cwd 無關、不轉傳 floatingManifestUrl、主函數入口(全域 fetch 攔截、啟動之 chrome 為組內者、給 executablePath 不取組、取不到之字串)→ `test/api-ensureBins.test.mjs`;dist 經 ensureBins 取組並啟動 → `test/unit-dist.test.mjs`。T8(主幹模式)不適用。
- 改動範圍 → 測試:本套件無 `e2e-` 檔;全套 `npm test` 約 30 秒(暖)~40 秒(冷,首次解出),每輪跑全套。
