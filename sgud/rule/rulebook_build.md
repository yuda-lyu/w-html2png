# 規則帳本:打包、建置、測試寫法與平台

本檔自 `rulebook.md` 抽出(2026-12-12 h2p1105,只搬移,節號與標題不變);帳本之說明與各檔索引見 `rulebook.md`。

## 規則

### R4 打包相容
- 頂層不得宣告 `__filename`/`__dirname`;`import.meta` 只用 `url`(rollup UMD 墊片)。
- 盤點:Grep `^\s*(export\s+)?(let|const|var)\s+__(filename|dirname)` 與 `import\.meta\.(dirname|filename|resolve)` 於 `src/` 須 0 筆。
- 測試:`test/unit-dist.test.mjs`。

### R8 建置
- `toolg/` 之發布與建置腳本(`gDistRollup.mjs`、`cleanFolder.mjs` 等)依主控之跨套件規格(dspec)〈自有套件之發布與建置腳本〉,本套件不另立寫法(2026-11-02 起;原「以腳本位置推導 `src`/`dist`」已依該文件撤,改回 `'./src'`、`'./dist'`)。
- `toolg/gDistRollup.mjs` 之選項:`runin:'nodejs'`;external/globals 涵蓋所有用到之 Node 內建模組與 `w-playwright`(2026-11-13 起取代 `playwright-core`,R19;不打包進 dist)(含 wsemi `fsEnsureBins` 所需之 `url`、`crypto`、`stream`、`stream/promises`、`child_process`、`os`);失敗時印出並 `process.exitCode = 1`(不得只 `console.log`)。
- 盤點:Grep `catch` 於 `toolg/gDistRollup.mjs`。
- 測試:`test/unit-dist.test.mjs`(依 dspec 規則 4:把 `src/`、`toolg/gDistRollup.mjs`、`package.json` 複製到 `test/_tmp/dist/<名>/`,以 `spawn` 指定 cwd 執行 toolg 腳本;離開碼 0、0 筆 could not be resolved、無 invalid runin、產物存在、外部模組 ⊆ Node 內建 ∪ dependencies、可載入並匯出 `close`;語法錯 → 離開碼 1)。`test/unit-binManifest.test.mjs` 另以文字檢查 `globals` 與 `external` 同一份且涵蓋上列模組。

### R9 測試寫法
- 出圖斷言以語意(PNG、尺寸、非白像素、頁內自檢色)為主,對基準圖用容差比對(通道差>16 之像素數 ≤ 門檻),不逐位元;超容差三聯組落 `./testPending/`。
- 測試永不連外:需要真 chrome 之出圖測試於 `before` 以 `await setBinEnv('<tag>')`(`test/tools/binEnv.mjs`)取得——以 `bin/chrome` 之分割硬連結建本地鏡像、設 `W_BIN_MIRROR`、`W_BIN_OFFLINE=1`,組放預設快取 `<repo>/bin-cache/`(各測試檔共用,首次解出、之後命中),並先取得校驗一次使 421MB 之雜湊不與出圖重疊;取得邏輯之測試以本機 HTTP(埠 9040 真組、9041 假組)扮 GitHub,竄改／離線等以小型同形假組(`test/tools/fakeBundle.mjs`);在行程內開真 Chrome 之測試檔頂部 `import ./tools/fetchBlock.mjs`,子行程一律預載之。
- 臨時檔只放 `test/_tmp/<案名>/`,`after` 刪除;不得用 `./tmp/`。
- JSDoc 之 `@example` 須可直接執行(含匯入):`test/unit-docExample.test.mjs` 自 `src/WHtml2png.mjs` 取出範例原文,本套件以替身供應,於子行程實跑並驗所寫之檔(2026-12-29 hp1762)。
- 盤點:Grep `deepStrictEqual\(rr, rt\)` 於 `test/` 之出圖案須 0 筆。

### R15 平台(D-10)
- 未給 `executablePath` 時限 Windows(免安裝 Chrome 只有 Windows 版);給 `executablePath` 時不限平台。
- 測試:`test/unit-errors.test.mjs`(以子行程覆寫 `process.platform`)。
