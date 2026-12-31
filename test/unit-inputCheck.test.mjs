import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import WHtml2png from '../src/WHtml2png.mjs'
import { installFake } from './tools/fakeChromium.mjs'


//規則R21: 位置參數width、height、scale帶預設值(700、400、3), 視同opt鍵依dspec〈輸入參數之檢測機制〉K3: 先以有效數字判定, 非預期之輸入改用預設, 有效者才取整(width、height四捨五入, 須>=1)
//規則R22: opt.executablePath給了而非既有檔案時reject固定訊息, 不回顯所給之值(dspec V19格式、V20)
//以假playwright瀏覽器記錄頁面之setViewportSize與context之deviceScaleFactor, 斷言實際用於出圖之值
let fdTest = path.resolve('./test/_tmp/inputCheck')
let html = '<div>x</div>'
let exe = process.execPath //executablePath只需為存在之檔案(w-playwright所呼叫之BrowserType已以setBrowserTypeForTest取代, 不會執行)
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))
let label = (v) => {
    try {
        return typeof v === 'string' ? JSON.stringify(v) : String(v)
    }
    catch (err) {
        return '(unprintable)'
    }
}


describe('unit-inputCheck', function() {

    this.timeout(60000)

    let env = null

    before(function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        fs.mkdirSync(fdTest, { recursive: true })
    })

    after(function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    beforeEach(function() {
        env = installFake()
    })

    afterEach(async function() {
        await env.releaseAll()
        env.restore()
    })

    //draw, 以single模式出圖一次, 回傳實際用於出圖之{ width, height, scale }
    let draw = async (w, h, s) => {
        let n = env.launches.length
        let r = await settle(WHtml2png(w, h, s, html, { mode: 'single', executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest }))
        assert.strict.equal(r.ok, true, r.e)
        assert.strict.equal(env.launches.length, n + 1)
        let b = env.launches[n]
        return { width: b.pages[0].viewport.width, height: b.pages[0].viewport.height, scale: b.contexts[0].opt.deviceScaleFactor }
    }

    //spec: R21(K3) 非預期之輸入: 非有效數字(非數字、非數字字串、NaN、Infinity、物件、布林)、取整後小於1(0、負數、0.3、0.49)
    let invalidWH = [0, -1, -0.4, 0.3, 0.49, 'abc', '', '  ', NaN, Infinity, -Infinity, null, true, {}, [], [5], '0x10', '1e400']
    //spec: R21 有效數字先判定再取整(四捨五入)
    let validWH = [[0.5, 1], [1.4, 1], [1.5, 2], [120, 120], ['120', 120], [' 120 ', 120], ['1e2', 100], [119.6, 120]]

    for (let v of invalidWH) {
        it(`width ${label(v)} is unexpected -> default 700`, async function() {
            let r = await draw(v, 50, 1)
            assert.strict.equal(r.width, 700)
            assert.strict.equal(r.height, 50)
        })
        it(`height ${label(v)} is unexpected -> default 400`, async function() {
            let r = await draw(100, v, 1)
            assert.strict.equal(r.height, 400)
            assert.strict.equal(r.width, 100)
        })
    }

    for (let [v, n] of validWH) {
        it(`width ${label(v)} -> ${n}, height ${label(v)} -> ${n}`, async function() {
            let r = await draw(v, v, 1)
            assert.strict.equal(r.width, n)
            assert.strict.equal(r.height, n)
        })
    }

    //spec: R21(K3) scale非預期之輸入(非有效數字、<=0)改用預設3; 有效者原值使用(不取整)
    let invalidScale = [0, -1, 'abc', '', NaN, Infinity, null, true, {}, [2]]
    for (let v of invalidScale) {
        it(`scale ${label(v)} is unexpected -> default 3`, async function() {
            let r = await draw(100, 50, v)
            assert.strict.equal(r.scale, 3)
        })
    }
    for (let [v, n] of [[0.3, 0.3], ['2', 2], [1.5, 1.5], [' 2.5 ', 2.5]]) {
        it(`scale ${label(v)} -> ${n}`, async function() {
            let r = await draw(100, 50, v)
            assert.strict.equal(r.scale, n)
        })
    }

    it('未給width、height、scale(undefined)時取預設700、400、3', async function() {
        let r = await draw(undefined, undefined, undefined)
        assert.strict.deepStrictEqual(r, { width: 700, height: 400, scale: 3 })
    })

    it('html非有效字串仍reject(必要參數, 無預設), 不啟動瀏覽器', async function() {
        for (let v of ['', null, 5]) {
            let r = await settle(WHtml2png(100, 50, 1, v, { mode: 'single', executablePath: exe, retry: 1 }))
            assert.strict.deepStrictEqual(r, { ok: false, e: 'invalid html: must be a non-empty string' })
        }
        assert.strict.equal(env.launches.length, 0)
    })

    it('opt.executablePath給了而非既有檔案: reject固定訊息, 不含所給之路徑, 不啟動瀏覽器(R22)', async function() {
        let marker = 'h2p-marker-1079'
        for (let fp of [path.join(fdTest, marker, 'no-chrome.exe'), fdTest + path.sep + marker]) {
            let r = await settle(WHtml2png(100, 50, 1, html, { mode: 'single', executablePath: fp, retry: 1 }))
            assert.strict.equal(r.ok, false)
            assert.strict.equal(r.e, 'invalid opt.executablePath: must be an existing file') //R22: dspec V19之格式, 固定訊息
            assert.strict.equal(r.e.includes(marker), false) //R22: 不回顯所給之值(V20)
        }
        //資料夾亦非檔案
        let r2 = await settle(WHtml2png(100, 50, 1, html, { mode: 'single', executablePath: fdTest, retry: 1 }))
        assert.strict.equal(r2.e, 'invalid opt.executablePath: must be an existing file')
        assert.strict.equal(r2.e.includes(fdTest), false)
        assert.strict.equal(env.launches.length, 0)
    })

})
