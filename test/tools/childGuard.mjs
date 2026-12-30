//子行程: 不設替身而呼叫WHtml2png一次, 輸出 RESULT { ok, errType, err }; executablePath為存在之非執行檔(本檔), 故守門未拒絕時於建立行程即失敗(錯誤代碼不同), 不起任何程式
//(w-playwright有替身時不先查登入守門, 故此處不設替身)
//CHILD_MODE: 'single'|'alive'; 供以子行程之環境變數(登入守門開啟且讀不到錯誤次數)斷言啟動前即被拒絕
//CHILD_CORE_VERSION: 有給者於載入w-playwright之前改寫其所讀之playwright-core版本, 代表依賴樹之playwright-core被換成他版(啟動前即以E_PW_VERSION拒絕)
//RESULT另含logs: opt.funLog收到之各則{ label, safe, message }
import { createRequire } from 'module'
import { fileURLToPath } from 'url'


if (process.env.CHILD_CORE_VERSION) {
    let requireWpw = createRequire(createRequire(import.meta.url).resolve('w-playwright'))
    requireWpw('playwright-core/package.json').version = process.env.CHILD_CORE_VERSION //同一份CJS快取
}
let { default: WHtml2png } = await import('../../src/WHtml2png.mjs')

let exe = fileURLToPath(import.meta.url)
let logs = []
let funLog = (label, safe, detail) => {
    logs.push({ label, safe, message: detail instanceof Error ? detail.message : String(detail) })
}
let r = await WHtml2png(100, 50, 1, '<div>x</div>', { mode: process.env.CHILD_MODE || 'single', executablePath: exe, retry: 1, funLog })
    .then((b64) => ({ ok: true, len: b64.length }), (err) => ({ ok: false, errType: typeof err, err: err instanceof Error ? err.message : String(err) }))
await WHtml2png.close()
console.log('RESULT ' + JSON.stringify({ ...r, logs }))
