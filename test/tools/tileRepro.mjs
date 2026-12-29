//同時出圖得到重複拼貼之圖之重現(規則R25): 以閘門固定兩個同時之alive呼叫A、B之步驟先後, 使「B關頁」必落在「A截圖期間」, 不靠機率
//步驟: A開頁完成 -> B才開頁(同一視窗時B成為前景分頁, A轉為背景; 若同時開頁而該context尚無視窗, Chrome會各開一個視窗而不重現) -> A、B各自設大小與載入 -> B截圖完成而欲關頁(扣住) -> A開始截圖, msClose毫秒後放行B關頁
//A、B共用同一context(同一視窗之兩個分頁)者, B關閉使A回到前景而視窗重新排版, A之顯示區被改回視窗大小, 截圖即為重複拼貼; 各自context(各自視窗)者不受影響
//閘門掛在真瀏覽器之context.newPage、page.setViewportSize、page.screenshot、page.close之前後, 不改其結果; 各閘門皆有上限, 流程改變時不懸置
//命令列(於套件根執行): node test/tools/tileRepro.mjs [--src <WHtml2png.mjs之路徑, 預設src/WHtml2png.mjs>] [--exe <瀏覽器執行檔, 預設套件自帶chrome>] [--pairs 10] [--scale 3] [--width 900] [--height 700] [--ms-close 20]
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import wpw from 'w-playwright'
import { decodePng } from './png.mjs'


//cell, 測試頁每格之邊長(px); 各格顏色相異, 任一格錯位即可由顏色判定
let cell = 50
let cellColor = (x, y) => [(x * 13 + 7) % 256, (y * 17 + 3) % 256, (x * 31 + y * 57) % 256]


//gridHtml, 寬width高height之異色方格頁面
function gridHtml(width, height) {
    let cs = ''
    for (let y = 0; y * cell < height; y++) {
        for (let x = 0; x * cell < width; x++) {
            cs += `<div style="position:absolute; left:${x * cell}px; top:${y * cell}px; width:${cell}px; height:${cell}px; background:rgb(${cellColor(x, y).join()});"></div>`
        }
    }
    return `<div style="position:absolute; left:0; top:0; width:${width}px; height:${height}px; overflow:hidden;">${cs}</div>`
}


//gridCheck, 檢查b64是否為gridHtml之正確出圖, 回傳{ size, wrong, total, period }: size為圖之寬x高(像素), wrong為中心顏色不符之格數, period為重複之週期(像素, 'w×h', 無重複為null)
function gridCheck(b64, width, height, scale) {
    let img = decodePng(b64)
    let at = (px, py) => img.data.readUInt32BE((py * img.width + px) * 4)
    let wrong = 0
    let total = 0
    for (let y = 0; (y + 1) * cell <= height; y++) {
        for (let x = 0; (x + 1) * cell <= width; x++) {
            total++
            let [r, g, b] = cellColor(x, y)
            let v = at(Math.floor((x + 0.5) * cell * scale), Math.floor((y + 0.5) * cell * scale))
            if (v !== r * 16777216 + g * 65536 + b * 256 + 255) {
                wrong++
            }
        }
    }
    let period = null
    if (wrong > 0) {
        let find = (n, m, same) => {
            for (let p = cell; p < n; p++) {
                let ok = true
                for (let i = 0; ok && i < m; i += 37) {
                    for (let j = 0; ok && j + p < n; j += 7) {
                        ok = same(j, j + p, i)
                    }
                }
                if (ok) {
                    return p
                }
            }
            return null
        }
        let pw = find(img.width, img.height, (a, b, i) => at(a, i) === at(b, i))
        let ph = find(img.height, img.width, (a, b, i) => at(i, a) === at(i, b))
        period = pw === null && ph === null ? null : `${pw}x${ph}`
    }
    return { size: `${img.width}x${img.height}`, wrong, total, period }
}


//tileRepro, 以WHtml2png依序執行pairs組(每組A、B兩張同時, alive模式), 回傳{ images, bad, nContexts, shared }: images為全部之出圖檢查結果, bad為壞圖數, nContexts為建立之context數, shared為A、B共用同一context之組數
async function tileRepro({ WHtml2png, executablePath, pairs = 5, scale = 3, width = 900, height = 700, msClose = 20, msGate = 10000 }) {
    let html = gridHtml(width, height)
    let nContexts = 0
    let shared = 0
    let pair = null

    let sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    let gate = () => {
        let g = {}
        g.pm = new Promise((resolve) => {
            g.open = resolve
        })
        return g
    }
    let wait = async (g) => {
        let timer = null
        await Promise.race([g.pm, new Promise((resolve) => {
            timer = setTimeout(resolve, msGate)
        })])
        clearTimeout(timer)
    }

    let openPage = async (context, newPage) => {
        let p = pair
        p.contexts.push(context)
        let isA = p.contexts.length === 1
        if (!isA) {
            shared += p.contexts[0] === context ? 1 : 0
            await wait(p.openedA)
        }
        let page = await newPage.apply(context)
        let opened = isA ? p.openedA : p.openedB
        opened.open()
        let { setViewportSize, screenshot, close } = page
        page.setViewportSize = async (...args) => {
            if (isA) {
                await wait(p.openedB)
            }
            return setViewportSize.apply(page, args)
        }
        page.screenshot = async (...args) => {
            if (!isA) {
                return screenshot.apply(page, args)
            }
            await wait(p.closingB)
            let pm = screenshot.apply(page, args)
            sleep(msClose).then(p.shotA.open)
            return pm
        }
        page.close = async (...args) => {
            if (!isA) {
                p.closingB.open()
                await wait(p.shotA)
            }
            return close.apply(page, args)
        }
        return page
    }

    let restore = wpw.onBrowserCreated((browser) => {
        let { newContext } = browser
        browser.newContext = async (...args) => {
            let context = await newContext.apply(browser, args)
            nContexts++
            let { newPage } = context
            context.newPage = () => openPage(context, newPage)
            return context
        }
    })

    let images = []
    try {
        for (let i = 0; i < pairs; i++) {
            pair = { contexts: [], openedA: gate(), openedB: gate(), closingB: gate(), shotA: gate() }
            let bs = await Promise.all([0, 1].map(() => WHtml2png(width, height, scale, html, { mode: 'alive', executablePath, retry: 1, timeout: 60000 })))
            images.push(...bs.map((b) => gridCheck(b, width, height, scale)))
        }
    }
    finally {
        restore()
        await WHtml2png.close()
    }
    return { images, bad: images.filter((v) => v.wrong > 0).length, nContexts, shared }
}


//命令列
async function main() {
    let args = process.argv.slice(2)
    let arg = (key, def) => {
        let i = args.indexOf(`--${key}`)
        return i < 0 ? def : args[i + 1]
    }
    let { setBinEnv, getChromeExe } = await import('./binEnv.mjs')
    let restoreBin = await setBinEnv('tileRepro')
    try {
        let executablePath = arg('exe', null) || await getChromeExe()
        let WHtml2png = (await import(pathToFileURL(path.resolve(arg('src', './src/WHtml2png.mjs'))).href)).default
        let pairs = Number(arg('pairs', 10))
        let t = Date.now()
        let r = await tileRepro({
            WHtml2png,
            executablePath,
            pairs,
            scale: Number(arg('scale', 3)),
            width: Number(arg('width', 900)),
            height: Number(arg('height', 700)),
            msClose: Number(arg('ms-close', 20)),
        })
        let ks = r.images.filter((v) => v.wrong > 0).map((v) => `${v.size} 週期${v.period} 錯格${v.wrong}/${v.total}`)
        console.log(`${pairs}組${r.images.length}張, 壞圖${r.bad}張, 共用context ${r.shared}組, 建立context ${r.nContexts}個, ${Date.now() - t}ms`)
        console.log([...new Set(ks)].map((k) => `${k} ×${ks.filter((v) => v === k).length}`).join('\n'))
    }
    finally {
        restoreBin()
    }
}


if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((err) => {
        console.log(err)
        process.exitCode = 1
    })
}


export { gridHtml, gridCheck, tileRepro }
