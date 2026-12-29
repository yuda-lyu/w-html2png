//子行程: 不設替身而呼叫WHtml2png一次, 輸出 RESULT { ok, errType, err }; executablePath為存在之非執行檔(本檔), 故守門未拒絕時於建立行程即失敗(錯誤代碼不同), 不起任何程式
//(w-playwright有替身時不先查登入守門, 故此處不設替身)
//CHILD_MODE: 'single'|'alive'; 供以子行程之環境變數(登入守門開啟且讀不到錯誤次數)斷言啟動前即被拒絕
import { fileURLToPath } from 'url'
import WHtml2png from '../../src/WHtml2png.mjs'


let exe = fileURLToPath(import.meta.url)
let r = await WHtml2png(100, 50, 1, '<div>x</div>', { mode: process.env.CHILD_MODE || 'single', executablePath: exe, retry: 1 })
    .then((b64) => ({ ok: true, len: b64.length }), (err) => ({ ok: false, errType: typeof err, err: err instanceof Error ? err.message : String(err) }))
await WHtml2png.close()
console.log('RESULT ' + JSON.stringify(r))
