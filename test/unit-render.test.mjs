import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import WHtml2png from '../src/WHtml2png.mjs'
import { decodePng, classifyCenter } from './tools/png.mjs'
import { setBinEnv } from './tools/binEnv.mjs'
import { settledRun } from './tools/settledRun.mjs'


//規則R1: 內容中之$樣式與佔位字樣於頁面中逐字呈現; 頁內自檢後塗色: 綠=逐字, 紅=被改寫, 白=腳本壞掉; 自檢碼本身以字元碼組期望字串


let codes = (s) => `String.fromCharCode(${[...s].map((c) => c.charCodeAt(0)).join(',')})`
let paint = (cond) => `document.body.style.background = (${cond}) ? "rgb(0,255,0)" : "rgb(255,0,0)";`
let onload = (body) => `window.addEventListener("load", function () { ${body} });`


//draw, 經settledRun: 頁內自檢之塗色(頁尾腳本、load事件處理)只於頁面完成載入後才在保證內(R18), 前提以page-settled事件驗(每次嘗試皆已load), 不成立才再做一次(h2p1105, 裁示8a)
let draw = async (html, opt) => {
    let { v: b64 } = await settledRun((onTrace) => WHtml2png(200, 100, 1, html, { mode: 'alive', retry: 1, onTrace, ...opt }))
    let img = decodePng(b64)
    assert.strict.equal(`${img.width}x${img.height}`, '200x100')
    return classifyCenter(img)
}


describe('unit-render', function() {

    this.timeout(900000) //只防懸置: 前提(各次嘗試皆於等待上限內完成載入)不成立時至多再做兩次

    let restoreBin = null

    before(async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        restoreBin = await setBinEnv('renderMirror') //套件自帶之chrome由本機鏡像經ensureBins取得, 不連外網
    })

    after(async function() {
        await WHtml2png.close()
        if (restoreBin) {
            restoreBin()
        }
    })

    for (let tok of ['plain', '$&', '$\'', '$`', '$$']) {
        it(`execJsPost string literal with ${tok} is verbatim`, async function() {
            let val = `A${tok}B`
            let c = await draw('<div></div>', { execJsPost: `var s = "${val}"; ${paint(`s === ${codes(val)}`)}` })
            assert.strict.equal(c, 'green')
        })
    }

    for (let tok of ['$&', '$$']) {
        it(`execJsHead string literal with ${tok} is verbatim`, async function() {
            let val = `A${tok}B`
            let c = await draw('<div></div>', { execJsHead: `var s = "${val}"; ${onload(paint(`s === ${codes(val)}`))}` })
            assert.strict.equal(c, 'green')
        })
    }

    for (let tok of ['$&', '{cExecJsPost}']) {
        it(`html text with ${tok} is verbatim`, async function() {
            let val = `A${tok}B`
            let c = await draw(`<p id="t">${val}</p>`, { execJsPost: onload(paint(`document.getElementById("t").childNodes[0].nodeValue === ${codes(val)}`)) })
            assert.strict.equal(c, 'green')
        })
    }

    //spec: 規則R1、R24: stylesHead、scriptsHead之網址以屬性值逸出, 瀏覽器解析屬性值後還原原網址(以data url驗, 不需網路)
    it('stylesHead與scriptsHead之網址含雙引號時於瀏覽器內仍完整載入', async function() {
        let c = await draw('<div></div>', {
            stylesHead: ['data:text/css,body::before{content:"q"}'],
            scriptsHead: ['data:text/javascript,window.__u="a<b"'],
            execJsPost: paint(`window.__u === ${codes('a<b')} && getComputedStyle(document.body, "::before").content === ${codes('"q"')}`),
        })
        assert.strict.equal(c, 'green')
    })

    it('injected library code (lodash.min.js contains "\\$&") works', async function() {
        let code = fs.readFileSync(path.resolve('./node_modules/lodash/lodash.min.js'), 'utf8')
        assert.ok(code.includes('$&'))
        let c = await draw('<div></div>', {
            execJsHead: code,
            execJsPost: paint(`_.escapeRegExp("a.b") === "a" + String.fromCharCode(92) + ".b"`),
        })
        assert.strict.equal(c, 'green')
    })

})
