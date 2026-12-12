import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import WHtml2png from '../src/WHtml2png.mjs'
import { installFake } from './tools/fakeChromium.mjs'
import { setBinEnv } from './tools/binEnv.mjs'


//規則R21第2項(h2p1105): 尺寸上限為模組常數(不開放opt), 超過即以固定訊息reject(訊息只含規則與程式常數, 不回顯所給之值, dspec V19、V20), 先於取得與啟動瀏覽器; 上限內之有限值皆交瀏覽器出圖, 不落入Playwright之原錯誤
//上限(README〈尺寸上限〉與JSDoc所載): 寬100000、高65536、scale 1000、輸出之寬或高(寬或高×scale)500000、輸出像素(寬×高×scale²)100000000; 寬高先四捨五入取整後再比對
let fdTest = path.resolve('./test/_tmp/sizeLimit')
let html = '<div style="position:fixed;left:0;top:0;right:0;bottom:0;background:#00ff00"></div>'
let exe = process.execPath //假瀏覽器: executablePath只需為存在之檔案(BrowserType已以setBrowserTypeForTest取代, 不會執行)
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))

//inside, 上限內之邊界案(各上限恰等於上限者): [寬, 高, scale, 輸出寬, 輸出高]
let inside = [
    [100000, 1, 1, 100000, 1], //寬上限
    [1, 65536, 1, 1, 65536], //高上限
    [1, 1, 1000, 1000, 1000], //scale上限
    [100000, 1, 5, 500000, 5], //輸出寬上限
    [1, 50000, 10, 10, 500000], //輸出高上限
    [10000, 10000, 1, 10000, 10000], //輸出像素上限
]

//outside, 恰超過各上限者與其固定訊息(先比對者先報)
let outside = [
    [[100001, 1, 1], 'invalid width: must be at most 100000'],
    [[1, 65537, 1], 'invalid height: must be at most 65536'],
    [[1, 1, 1000.5], 'invalid scale: must be at most 1000'],
    [[100000, 1, 5.00001], 'invalid width * scale: must be at most 500000'],
    [[1, 50000, 10.00001], 'invalid height * scale: must be at most 500000'],
    [[20000, 5001, 1], 'invalid width * height * scale^2: must be at most 100000000'], //寬、高、邊長皆在上限內, 只像素超過
    [[1e21, 1, 1], 'invalid width: must be at most 100000'], //有限之極大值亦不落入Playwright原錯誤
    [[1, 1, 1e21], 'invalid scale: must be at most 1000'],
]

//pngSize, 讀PNG之IHDR(寬、高), 不解碼像素
let pngSize = (b64) => {
    let buf = Buffer.from(b64, 'base64')
    assert.strict.equal(buf.subarray(1, 4).toString('latin1'), 'PNG')
    return [buf.readUInt32BE(16), buf.readUInt32BE(20)]
}


describe('unit-sizeLimit', function() {

    this.timeout(60000)

    after(function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    describe('fake browser', function() {

        let env = null

        beforeEach(function() {
            fs.mkdirSync(fdTest, { recursive: true })
            env = installFake()
        })

        afterEach(async function() {
            await env.releaseAll()
            await WHtml2png.close()
            env.restore()
        })

        for (let mode of ['single', 'alive']) {

            for (let [w, h, s] of inside) {
                it(`${mode}: ${w}x${h}x${s}(恰等於上限) -> 交瀏覽器出圖, viewport與deviceScaleFactor為所給之值`, async function() {
                    let r = await settle(WHtml2png(w, h, s, html, { mode, executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest }))
                    assert.strict.equal(r.ok, true, r.e) //R21: 上限內不拒絕
                    let b = env.launches[0]
                    assert.strict.deepStrictEqual(b.pages[0].viewport, { width: w, height: h })
                    assert.strict.equal(b.contexts[0].opt.deviceScaleFactor, s)
                })
            }

            for (let [[w, h, s], msg] of outside) {
                it(`${mode}: ${w}x${h}x${s}(恰超過上限) -> reject固定訊息'${msg}', 不啟動瀏覽器`, async function() {
                    let r = await settle(WHtml2png(w, h, s, html, { mode, executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest }))
                    assert.strict.equal(r.ok, false)
                    assert.strict.equal(r.e, msg) //R21、V19、V20: 固定訊息, 不回顯所給之值
                    assert.strict.equal(env.launchOpts.length, 0) //R21: 先於啟動瀏覽器
                })
            }

            it(`${mode}: 寬高先四捨五入取整再比對: '100000.4' -> 視為100000出圖; '100000.5' -> 視為100001而reject`, async function() {
                let r1 = await settle(WHtml2png('100000.4', 1, 1, html, { mode, executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest }))
                assert.strict.equal(r1.ok, true, r1.e)
                assert.strict.deepStrictEqual(env.launches[0].pages[0].viewport, { width: 100000, height: 1 })
                let r2 = await settle(WHtml2png('100000.5', 1, 1, html, { mode, executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest }))
                assert.strict.equal(r2.e, 'invalid width: must be at most 100000')
            })

        }

    })

    describe('bundled chrome', function() {

        let restoreBin = null

        before(async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            this.timeout(180000)
            restoreBin = await setBinEnv('sizeLimitMirror') //套件自帶之chrome由本機鏡像經ensureBins取得, 不連外網
        })

        after(async function() {
            await WHtml2png.close()
            if (restoreBin) {
                restoreBin()
            }
        })

        for (let mode of ['single', 'alive']) {
            for (let [w, h, s, ow, oh] of inside) {
                it(`${mode}: ${w}x${h}x${s}(恰等於上限) -> 真chrome出圖, 輸出${ow}x${oh}`, async function() {
                    this.timeout(180000)
                    let r = await settle(WHtml2png(w, h, s, html, { mode, retry: 1, fdHtml: fdTest, fdErr: fdTest }))
                    assert.strict.equal(r.ok, true, r.e) //R21第2項: 上限之依據為本機無頭實測可出圖者(h2p1105實測表)
                    assert.strict.deepStrictEqual(pngSize(r.v), [ow, oh])
                })
            }
        }

    })

})
