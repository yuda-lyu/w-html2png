import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { pathToFileURL } from 'url'
import { makeFakeBundle, makeFakePkg, putMirrorParts } from './tools/fakeBundle.mjs'
import { installFake } from './tools/fakeChromium.mjs'


//規則R24: opt於進入點一次讀完(快照), 呼叫後改寫、刪除或加上鍵, 或改寫所給之陣列, 皆不影響該次呼叫
//未給executablePath時, 取得套件自帶chrome須等待(檢驗檔案組), 期間呼叫端仍可改寫opt; 以假套件根(本套件src之副本)、假檔案組與離線鏡像使該等待確實發生, 瀏覽器為假playwright瀏覽器, 不連網、不啟動瀏覽器
let fdt = path.resolve('./test/_tmp/optSnapshot')
let html = '<div>x</div>'
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))
let binKeys = ['W_BIN_CACHE', 'W_BIN_MIRROR', 'W_BIN_OFFLINE']


//docKeys, JSDoc所列之opt各鍵
let docKeys = () => {
    let src = fs.readFileSync('src/WHtml2png.mjs', 'utf8')
    return [...src.matchAll(/^ \* @param \{[^}]+\} \[opt\.(\w+)=/gm)].map((m) => m[1])
}


describe('unit-optSnapshot', function() {

    this.timeout(60000)

    let env = null
    let envOld = {}
    let WHtml2png = null

    before(async function() {
        if (process.platform !== 'win32') {
            this.skip() //套件自帶之chrome只支援Windows
        }
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
        let fb = makeFakeBundle(fdt)
        let fdPkg = path.join(fdt, 'pkg')
        makeFakePkg(fdPkg, fb.manifest)
        for (let f of fs.readdirSync('src')) {
            fs.copyFileSync(path.join('src', f), path.join(fdPkg, 'src', f))
        }
        putMirrorParts(path.join(fdt, 'mirror'), fb.parts)
        for (let k of binKeys) {
            envOld[k] = process.env[k]
        }
        process.env.W_BIN_CACHE = path.join(fdt, 'cache')
        process.env.W_BIN_MIRROR = path.join(fdt, 'mirror')
        process.env.W_BIN_OFFLINE = '1'
        WHtml2png = (await import(pathToFileURL(path.join(fdPkg, 'src', 'WHtml2png.mjs')).href)).default
    })

    after(function() {
        for (let [k, v] of Object.entries(envOld)) {
            if (v === undefined) {
                delete process.env[k]
            }
            else {
                process.env[k] = v
            }
        }
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    beforeEach(function() {
        env = installFake({ pid: null })
    })

    afterEach(async function() {
        await env.releaseAll()
        await WHtml2png.close()
        env.restore()
    })

    //run, 以opt呼叫後立即以change改寫opt, 回傳結果與觀察所得; change執行時瀏覽器尚未啟動(前提)
    let run = async (opt, change) => {
        let pages = []
        let shot = env.cfg.screenshot
        env.cfg.screenshot = (pg) => {
            pages.push(pg.html)
            if (shot === 'reject') {
                throw new Error('fake screenshot failed')
            }
            return Buffer.from('fake-png')
        }
        let pm = settle(WHtml2png(100, 50, 1, html, opt))
        assert.strict.equal(env.launches.length, 0) //前提: 尚在取得自帶之chrome
        change(opt)
        let r = await pm
        return { r, pages }
    }

    for (let mode of ['single', 'alive']) {

        it(`${mode}: 呼叫後改寫各鍵之值, 仍用呼叫當下之值`, async function() {
            env.cfg.screenshot = 'reject'
            let es = []
            let es2 = []
            let logs = []
            let logs2 = []
            let fdErr = path.join(fdt, `err-${mode}`)
            let { r, pages } = await run({
                mode,
                retry: 1,
                timeout: 30000,
                writeError: true,
                fdErr,
                stylesHead: ['a.css'],
                onTrace: (e) => es.push(e),
                funLog: (label) => logs.push(label),
            }, (opt) => {
                Object.assign(opt, {
                    mode: mode === 'single' ? 'alive' : 'single',
                    retry: 2,
                    timeout: 40000,
                    writeError: false,
                    fdErr: path.join(fdt, 'err-other'),
                    stylesHead: ['b.css'],
                    onTrace: (e) => es2.push(e),
                    funLog: (label) => logs2.push(label),
                    funGetUrl: () => 'http://127.0.0.1/other',
                    funRetry: () => es2.push('funRetry'),
                    rejectOnPageError: true,
                })
            })
            assert.strict.equal(r.e, 'page.screenshot() failed (Error) in fun(page)\n')
            assert.strict.deepStrictEqual(es.filter((e) => e.type === 'attempt').map((e) => e.timeout), [30000]) //retry、timeout、onTrace
            assert.strict.deepStrictEqual(logs, ['w-html2png: page.screenshot() failed']) //funLog
            assert.strict.deepStrictEqual([es2.length, logs2.length], [0, 0])
            assert.strict.equal(fs.readdirSync(fdErr).length, 1) //writeError、fdErr
            assert.strict.equal(fs.existsSync(path.join(fdt, 'err-other')), false)
            assert.strict.equal(pages.length, 1) //以setContent載入(funGetUrl未採用)
            assert.strict.deepStrictEqual([pages[0].includes('a.css'), pages[0].includes('b.css')], [true, false])
            assert.strict.equal(env.launches[0].isConnected(), mode === 'alive') //mode
        })

    }

    it('呼叫後刪除鍵, 仍用呼叫當下之值', async function() {
        env.cfg.screenshot = 'reject'
        let es = []
        let logs = []
        let { r } = await run({
            retry: 1,
            timeout: 30000,
            onTrace: (e) => es.push(e),
            funLog: (label) => logs.push(label),
        }, (opt) => {
            for (let k of Object.keys(opt)) {
                delete opt[k]
            }
        })
        assert.strict.equal(r.e, 'page.screenshot() failed (Error) in fun(page)\n')
        assert.strict.deepStrictEqual(es.filter((e) => e.type === 'attempt').map((e) => e.timeout), [30000])
        assert.strict.deepStrictEqual(logs, ['w-html2png: page.screenshot() failed'])
    })

    it('呼叫後加上原本沒有之鍵, 不被採用', async function() {
        let es = []
        let { r, pages } = await run({}, (opt) => {
            Object.assign(opt, {
                timeout: 1,
                retry: 1,
                onTrace: (e) => es.push(e),
                stylesHead: ['b.css'],
                funGetUrl: () => 'http://127.0.0.1/other',
            })
        })
        assert.strict.equal(r.ok, true, r.e)
        assert.strict.equal(es.length, 0)
        assert.strict.equal(pages[0].includes('b.css'), false)
        assert.strict.equal(env.launches[0].calls.cdp, 0) //未給timeout者不取pid
    })

    it('呼叫後改寫所給之陣列與URL物件, 不影響該次呼叫', async function() {
        let u = new URL('http://h/a.css')
        let opt = { stylesHead: [u, 'c.css'], scriptsHead: ['a.js'], execJsHead: ['hh()'], execJsPost: ['pp()'] }
        let { r, pages } = await run(opt, () => {
            u.pathname = '/changed.css'
            opt.stylesHead[1] = 'changed.css'
            opt.scriptsHead.push('changed.js')
            opt.execJsHead.length = 0
            opt.execJsPost[0] = 'changed()'
        })
        assert.strict.equal(r.ok, true, r.e)
        assert.strict.equal(pages[0].includes('changed'), false)
        for (let v of ['href="http://h/a.css"', 'href="c.css"', 'src="a.js"', '<script>hh()</script>', '<script>pp()</script>']) {
            assert.ok(pages[0].includes(v), v)
        }
    })

    it('JSDoc所列之各鍵於呼叫返回前各讀恰一次, 其後不再讀', async function() {
        let keys = docKeys()
        assert.strict.equal(keys.length, 20, keys.join()) //前提: 樣式確實取得全部選項
        let vs = { retry: 1, funLog: () => {} }
        let n = {}
        let opt = {}
        for (let k of keys) {
            n[k] = 0
            Object.defineProperty(opt, k, {
                enumerable: true,
                get: () => {
                    n[k]++
                    return vs[k]
                },
            })
        }
        let once = Object.fromEntries(keys.map((k) => [k, 1]))
        let { r } = await run(opt, () => {
            assert.strict.deepStrictEqual({ ...n }, once)
        })
        assert.strict.equal(r.ok, true, r.e)
        assert.strict.deepStrictEqual(n, once)
    })

})
