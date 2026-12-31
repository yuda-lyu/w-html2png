import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { pathToFileURL } from 'url'
import { installFake } from './tools/fakeChromium.mjs'


//規則R11: 頁面函式庫(lodash、wsemi)由本機檔案供應, 每行程各檔讀成一次即快取; 讀取失敗者不快取, 該次改自CDN載入並經診斷出口通知, 下一次出圖再讀
//讀取失敗以fs.readFileSync之替身造成(只對指定之檔拋錯); 各案以src之副本取得未快取之模組, 瀏覽器為假playwright瀏覽器, 另記其context.route所攔截之網址
let fdTest = path.resolve('./test/_tmp/libRoutes')
let exe = process.execPath //executablePath只需為存在之檔案(BrowserType已取代, 不會執行)
let urlLodash = 'https://cdn.jsdelivr.net/npm/lodash/lodash.min.js'
let urlWsemi = 'https://yuda-lyu.github.io/wsemi/dist/wsemi.umd.js'
let pngFake = Buffer.from('fake-png').toString('base64')
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))


describe('unit-libRoutes', function() {

    this.timeout(20000)

    let env = null
    let nCopy = 0
    let read0 = fs.readFileSync
    let reads = [] //所讀之函式庫檔名(lodash.min.js、wsemi.umd.js)
    let busy = new Set() //須以EBUSY失敗之檔名

    before(function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        fs.mkdirSync(fdTest, { recursive: true })
        fs.readFileSync = (fp, ...args) => {
            let fn = path.basename(String(fp))
            if (fn === 'lodash.min.js' || fn === 'wsemi.umd.js') {
                reads.push(fn)
                if (busy.has(fn)) {
                    throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${fp}'`), { code: 'EBUSY' })
                }
            }
            return read0(fp, ...args)
        }
    })

    after(function() {
        fs.readFileSync = read0
        fs.rmSync(fdTest, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    let W = null
    beforeEach(async function() {
        reads = []
        busy.clear()
        env = installFake({ pid: null })
        nCopy++
        let fd = path.join(fdTest, `src${nCopy}`)
        fs.cpSync('src', fd, { recursive: true })
        W = (await import(pathToFileURL(path.join(fd, 'WHtml2png.mjs')).href)).default
    })

    afterEach(async function() {
        await W.close()
        await env.releaseAll()
        env.restore()
    })

    //draw, 出圖一次, 回傳{ r, logs, routes }: logs為funLog所收, routes為本次所用context之攔截網址
    let draw = async (mode) => {
        let logs = []
        let used = null
        env.cfg.screenshot = (pg) => {
            used = pg.ctx
            return Buffer.from('fake-png')
        }
        for (let b of env.launches) {
            b.cfg.screenshot = env.cfg.screenshot
        }
        let r = await settle(W(100, 50, 1, '<div>x</div>', { mode, executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest, funLog: (...args) => logs.push(args) }))
        return { r, logs, routes: used.routes, ctx: used }
    }

    for (let mode of ['single', 'alive']) {

        //spec: 該次改自CDN載入而不視為失敗, 通知該次之funLog; 下一次再讀, 讀得即改由本機供應; 讀成者不再讀
        it(`${mode}: wsemi之檔第一次讀不到: 該次照常出圖並通知一則, 下一次再讀而由本機供應`, async function() {
            busy.add('wsemi.umd.js')
            let a = await draw(mode)
            assert.deepEqual(a.r, { ok: true, v: pngFake })
            assert.deepEqual(a.routes, [urlLodash])
            assert.deepEqual(a.logs.map((v) => v.slice(0, 2)), [[
                'w-html2png: read local wsemi/dist/wsemi.umd.js failed, the page loads it from CDN',
                { step: 'read local library', attempt: 1, errType: 'Error', errCode: 'EBUSY' },
            ]])
            assert.match(String(a.logs[0][2].message), /^EBUSY: /) //原錯誤只在細節

            busy.clear()
            let b = await draw(mode)
            assert.deepEqual(b.r, { ok: true, v: pngFake })
            assert.deepEqual(b.routes, [urlLodash, urlWsemi])
            assert.deepEqual(b.logs, [])

            let c = await draw(mode)
            assert.deepEqual(c.routes, [urlLodash, urlWsemi])
            assert.deepEqual(reads, ['lodash.min.js', 'wsemi.umd.js', 'wsemi.umd.js'])
        })

        //spec: 仍讀不到者, 每次出圖各通知一則
        it(`${mode}: 兩檔皆持續讀不到: 每次照常出圖, 各通知兩則`, async function() {
            busy.add('lodash.min.js')
            busy.add('wsemi.umd.js')
            for (let i = 0; i < 2; i++) {
                let a = await draw(mode)
                assert.deepEqual(a.r, { ok: true, v: pngFake })
                assert.deepEqual(a.routes, [])
                assert.deepEqual(a.logs.map((v) => v[0]), [
                    'w-html2png: read local lodash/lodash.min.js failed, the page loads it from CDN',
                    'w-html2png: read local wsemi/dist/wsemi.umd.js failed, the page loads it from CDN',
                ])
            }
        })

    }

    //spec: 由本機檔案供應, 其後自快取供應者相同, 讀成者不再讀
    it('供應之內容為已安裝之檔案, 其後之context亦同', async function() {
        let { default: routeLibs, resolveLibFile } = await import(pathToFileURL(path.join(fdTest, `src${nCopy}`, 'libRoutes.mjs')).href)
        for (let i = 0; i < 2; i++) {
            let got = new Map()
            let fails = []
            await routeLibs({ route: async (url, fn) => fn({ fulfill: (r) => got.set(url, r) }) }, (mod) => fails.push(mod))
            assert.deepEqual(fails, [])
            assert.deepEqual([...got.keys()], [urlLodash, urlWsemi])
            for (let [url, mod] of [[urlLodash, 'lodash/lodash.min.js'], [urlWsemi, 'wsemi/dist/wsemi.umd.js']]) {
                let r = got.get(url)
                assert.deepEqual([r.status, r.contentType], [200, 'application/javascript; charset=utf-8'])
                assert.ok(Buffer.isBuffer(r.body) && r.body.equals(read0(resolveLibFile(mod))), `${mod}, ${i}`)
            }
        }
        assert.deepEqual(reads, ['lodash.min.js', 'wsemi.umd.js'])
    })

    //spec: alive之context由本機供應齊全者照舊重用; 有缺者用畢關閉, 不再重用
    it('alive: 函式庫有缺之context用畢即關閉, 其後之context齊全而重用', async function() {
        busy.add('lodash.min.js')
        let a = await draw('alive')
        assert.equal(a.ctx.closed, true)
        busy.clear()
        let b = await draw('alive')
        let c = await draw('alive')
        assert.equal(b.ctx.closed, false)
        assert.equal(b.ctx === c.ctx, true)
        assert.equal(env.launches.length, 1)
        assert.equal(env.launches[0].calls.newContext, 2)
    })

    //spec: 未給funLog時經console.warn輸出標籤與安全摘要, 不用console.error, 不含路徑
    it('未給funLog: console.warn一則(標籤與安全摘要), console.error無輸出', async function() {
        busy.add('wsemi.umd.js')
        let outs = []
        let warn0 = console.warn
        let error0 = console.error
        console.warn = (...args) => outs.push(['warn', ...args])
        console.error = (...args) => outs.push(['error', ...args])
        try {
            assert.deepEqual(await settle(W(100, 50, 1, '<div>x</div>', { executablePath: exe, retry: 1 })), { ok: true, v: pngFake })
        }
        finally {
            console.warn = warn0
            console.error = error0
        }
        assert.deepEqual(outs, [['warn', 'w-html2png: read local wsemi/dist/wsemi.umd.js failed, the page loads it from CDN', { step: 'read local library', attempt: 1, errType: 'Error', errCode: 'EBUSY' }]])
    })

    //spec: 解析不到檔案(套件夾內沒有該檔)者同讀取失敗
    it('解析不到檔案: 以固定說明之錯誤通知, 不讀檔', async function() {
        let fd = path.join(fdTest, `src${nCopy}`)
        let fp = path.join(fd, 'libRoutesX.mjs')
        let c = read0(path.join(fd, 'libRoutes.mjs'), 'utf8')
        assert.equal(c.split(`mod: 'lodash/lodash.min.js'`).length, 2)
        fs.writeFileSync(fp, c.replace(`mod: 'lodash/lodash.min.js'`, `mod: 'lodash/no-such-file.js'`), 'utf8')
        let { default: routeLibs } = await import(pathToFileURL(fp).href)
        let fails = []
        let urls = []
        await routeLibs({ route: async (url) => urls.push(url) }, (mod, err) => fails.push([mod, err.message]))
        assert.deepEqual(fails, [['lodash/no-such-file.js', 'can not resolve lodash/no-such-file.js']])
        assert.deepEqual(urls, [urlWsemi])
        assert.deepEqual(reads, ['wsemi.umd.js'])
    })

    //spec: 已逾時被放棄之嘗試不輸出診斷(R23)
    it('已逾時被放棄之嘗試其後才建立context而讀不到: 不通知', async function() {
        busy.add('wsemi.umd.js')
        env.cfg.newContext = 'gate'
        let logs = []
        let r = await settle(W(100, 50, 1, '<div>x</div>', { executablePath: exe, retry: 1, timeout: 300, funLog: (...args) => logs.push(args) }))
        assert.equal(r.ok, false)
        assert.match(r.e, /^timeout\[300ms\] in strategy\.acquire/)
        env.launches[0].gates.newContext.resolve()
        for (let i = 0; i < 5; i++) {
            await new Promise((resolve) => setImmediate(resolve))
        }
        assert.deepEqual(reads, ['lodash.min.js', 'wsemi.umd.js']) //前提: 其後確已讀取
        assert.deepEqual(logs, [])
    })

})
