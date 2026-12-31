//子行程: 於啟動時之工作目錄(甲夾)呼叫後立即切換至CWD_CFG.fdB(乙夾), 輸出 RESULT {...}, 供驗相對路徑於呼叫當時定案(規則R24)
//CWD_CFG: { fdB, kind:'draw'|'bins', opt, mod } ; draw以假playwright瀏覽器出圖(第一次截圖失敗, 第二次成功), bins呼叫mod所指之ensureBins
import fs from 'fs'
import path from 'path'
import { mock } from 'node:test'
import { pathToFileURL } from 'url'


let cfg = JSON.parse(process.env.CWD_CFG)
let out = {}

if (cfg.kind === 'bins') {
    let { default: ensureBins } = await import(pathToFileURL(cfg.mod).href)
    let pm = ensureBins(cfg.opt)
    process.chdir(cfg.fdB)
    let r = await pm
    out.chrome = r.chrome
}
else {
    let { default: WHtml2png } = await import('../../src/WHtml2png.mjs')
    let { installFake } = await import('./fakeChromium.mjs')
    let n = 0
    let env = installFake({
        pid: null,
        screenshot: () => {
            n++
            if (n === 1) {
                throw new Error('fake screenshot failed')
            }
            return Buffer.from('fake-png')
        },
    })
    mock.timers.enable({ apis: ['setTimeout'] }) //重試前之5秒等待
    out.htmls = []
    let pm = WHtml2png(100, 50, 1, '<div>cwd-job</div>', {
        retry: 2,
        writeError: true,
        funLog: () => {},
        funGetUrl: (fp) => {
            out.htmls.push([fp, fs.existsSync(fp) && fs.readFileSync(fp, 'utf8').includes('cwd-job')])
            return 'file:///x.html'
        },
        onTrace: (e) => {
            if (e.type === 'retry') {
                setImmediate(() => mock.timers.tick(5000))
            }
        },
        ...cfg.opt,
    })
    process.chdir(cfg.fdB)
    out.b64 = await pm
    out.exes = env.launchOpts.map((o) => o.executablePath)
    mock.timers.reset()
    env.restore()
}
out.cwd = path.resolve('.')
console.log('RESULT ' + JSON.stringify(out))
