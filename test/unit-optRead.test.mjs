import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { mock } from 'node:test'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import WHtml2png from '../src/WHtml2png.mjs'
import buildHtml from '../src/buildHtml.mjs'
import { installFake, makeTracer } from './tools/fakeChromium.mjs'


//規則R24: opt各鍵之無效值處置(dspec〈輸入參數之檢測機制〉K3與其例外)
//一般之鍵給了而無效即改用預設(opt.debug為true時警告); executablePath、fdHtml、fdErr屬執行檔路徑與寫入目標之安全相關鍵, 給了而無效即拒絕
//以假playwright瀏覽器記錄啟動選項與嘗試次數, 重試前之5秒等待以假時鐘(node:test mock.timers)推進
let fdTest = path.resolve('./test/_tmp/optRead')
let html = '<div>x</div>'
let exe = process.execPath //executablePath只需為存在之檔案(BrowserType已取代, 不會執行)
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))
let label = (v) => {
    if (typeof v === 'bigint') {
        return `${v}n`
    }
    if (typeof v === 'string') {
        return JSON.stringify(v)
    }
    return Array.isArray(v) ? `[${v}]` : String(v)
}


describe('unit-optRead', function() {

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
        getOptReader.resetWarned()
    })

    afterEach(async function() {
        await WHtml2png.close()
        await env.releaseAll()
        env.restore()
    })

    let base = (o = {}) => ({ mode: 'single', executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest, ...o })
    let draw = (o) => settle(WHtml2png(100, 50, 1, html, o))

    describe('retry', function() {

        beforeEach(function() {
            mock.timers.enable({ apis: ['setTimeout'] })
        })

        afterEach(async function() {
            await WHtml2png.close() //先清除alive之閒置計時器再還原假時鐘
            mock.timers.reset()
        })

        //countAttempts, 每次截圖皆失敗, 回傳實際嘗試次數; 重試超過8次即以close()中止(修前之Infinity等永不返回)
        let countAttempts = async (retry) => {
            env.cfg.screenshot = 'reject'
            let tr = makeTracer()
            let pm = draw(base({ mode: 'alive', retry, onTrace: tr.onTrace }))
            let n = 0
            for (;;) {
                let x = await Promise.race([tr.waitCount('retry', n + 1).then(() => 'retry'), pm.then(() => 'done')])
                if (x === 'done') {
                    break
                }
                n++
                if (n === 8) {
                    await WHtml2png.close()
                }
                mock.timers.tick(5000)
            }
            let r = await pm
            assert.strict.equal(r.ok, false)
            return tr.of('attempt').length
        }

        //spec: R24 無效(非1以上之計數整數)取預設3
        for (let v of [Infinity, 'Infinity', '1e999', '0x10', 1e21, -Infinity, NaN, 0, -1, 2.5, 'abc', '', true, {}, [2], 4294967296]) {
            it(`retry ${label(v)} is invalid -> 3 attempts`, async function() {
                assert.strict.equal(await countAttempts(v), 3)
            })
        }

        //spec: R24 有效者(數字或數字字串, 1以上)為總嘗試次數
        for (let [v, n] of [[undefined, 3], [null, 3], [1, 1], ['2', 2], [' 4 ', 4], [5, 5]]) {
            it(`retry ${label(v)} -> ${n} attempts`, async function() {
                assert.strict.equal(await countAttempts(v), n)
            })
        }

    })

    describe('executablePath', function() {

        //spec: R24 安全相關鍵, 給了而非字串即拒絕, 不改用套件自帶之chrome, 不啟動瀏覽器
        for (let v of [123, 0, true, false, {}, [], [exe], 10n, () => exe]) {
            it(`executablePath ${typeof v === 'function' ? 'function' : label(v)} -> rejects`, async function() {
                let r = await draw(base({ executablePath: v }))
                assert.strict.deepStrictEqual(r, { ok: false, e: 'invalid opt.executablePath: must be a string' })
                assert.strict.equal(env.launches.length, 0)
            })
        }

        //spec: R24 未給(undefined、null、空字串)者用套件自帶之chrome
        for (let v of [undefined, null, '']) {
            it(`executablePath ${label(v)} is not given -> bundled chrome`, async function() {
                let r = await draw(base({ executablePath: v }))
                if (process.platform !== 'win32') {
                    assert.strict.equal(r.ok, false)
                    assert.ok(r.e.startsWith('operating system is not windows'), r.e)
                    return
                }
                assert.strict.equal(r.ok, true, r.e)
                let p = env.launchOpts[0].executablePath
                assert.strict.notEqual(p, exe)
                assert.strict.equal(path.basename(p), 'chrome.exe')
            })
        }

        //spec: dspec V4 嚴格鍵之opt須為一般物件
        it('opt為類別實例(非一般物件) -> rejects, 不啟動瀏覽器', async function() {
            class Opt {}
            let o = Object.assign(new Opt(), base())
            let r = await draw(o)
            assert.strict.deepStrictEqual(r, { ok: false, e: 'invalid opt: must be a readable object' })
            assert.strict.equal(env.launches.length, 0)
        })

    })

    describe('fdHtml, fdErr', function() {

        let nul = `a${String.fromCharCode(0)}b`
        let cases = [
            [123, 'must be a non-empty string'],
            [true, 'must be a non-empty string'],
            [{}, 'must be a non-empty string'],
            [[fdTest], 'must be a non-empty string'],
            ['', 'must be a non-empty string'],
            ['   ', 'must be a non-blank string'],
            [nul, 'must not contain a NUL character'],
            ['a/ /b', 'must not contain a blank path segment'],
            ['./  ', 'must not contain a blank path segment'],
        ]
        if (process.platform === 'win32') { //其他程式無法開啟或刪除之資料夾名稱, 只於Windows拒絕
            for (let v of ['con', 'sub/NUL', 'out.', 'out ', 'x./y']) {
                cases.push([v, 'must not contain a name that is reserved on Windows or ends with a dot or space'])
            }
            for (let v of ['a<b/c', 'a|b/c/d']) { //最末段以外之名稱含Windows不接受之字元: 該資料夾無從建立
                cases.push([v, 'must not contain a parent folder name with control characters or <>:"|?*'])
            }
        }

        for (let key of ['fdHtml', 'fdErr']) {

            //spec: R24 寫入目標, 給了而無效即拒絕(不論本次是否會寫入), 不啟動瀏覽器
            for (let [v, msg] of cases) {
                it(`${key} ${label(v)} -> rejects`, async function() {
                    let r = await draw(base({ [key]: v }))
                    assert.strict.deepStrictEqual(r, { ok: false, e: `invalid opt.${key}: ${msg}` })
                    assert.strict.equal(env.launches.length, 0)
                })
            }

        }

        //inCwd, 於暫存資料夾為工作目錄下執行, 以觀察相對路徑之預設
        let inCwd = async (name, run) => {
            let fd = path.join(fdTest, name)
            fs.mkdirSync(fd, { recursive: true })
            let cwd = process.cwd()
            process.chdir(fd)
            try {
                await run(fd)
            }
            finally {
                process.chdir(cwd)
            }
        }

        //spec: R24 未給者取預設'./_convertTemp'(相對於工作目錄)
        for (let v of [undefined, null]) {
            it(`fdHtml ${label(v)} is not given -> ./_convertTemp`, async function() {
                await inCwd(`html-${label(v)}`, async (fd) => {
                    let fps = []
                    let funGetUrl = (fp) => {
                        fps.push(fp)
                        return 'http://127.0.0.1/x'
                    }
                    let r = await draw(base({ fdHtml: v, funGetUrl }))
                    assert.strict.equal(r.ok, true, r.e)
                    assert.strict.equal(path.dirname(fps[0]), path.join(fd, '_convertTemp'))
                })
            })

            it(`fdErr ${label(v)} is not given -> ./_convertTemp`, async function() {
                await inCwd(`err-${label(v)}`, async (fd) => {
                    env.cfg.screenshot = 'reject'
                    let r = await draw(base({ fdErr: v, writeError: true }))
                    assert.strict.equal(r.ok, false)
                    let names = fs.readdirSync(path.join(fd, '_convertTemp'))
                    assert.strict.equal(names.length > 0, true)
                })
            })
        }

    })

    describe('一般之鍵給了而無效: 改用預設, opt.debug為true時警告', function() {

        //spec: R24(K3)、V19 各鍵之警告為固定詞彙(含該鍵之描述與預設值), 不含傳入之值
        let keys = [
            ['mode', 'x-mode', 'one of \'single\', \'alive\', using default \'single\''],
            ['modeHeadless', 'x-headless', 'one of true, false, \'new\', \'shell\', using default \'new\''],
            ['stylesHead', 'x-styles', 'an array (a lone element must be effective), using default []'],
            ['scriptsHead', { a: 1 }, 'an array (a lone element must be effective), using default []'],
            ['execJsHead', 5, 'a string or an array (a lone element must be effective), using default []'],
            ['execJsPost', true, 'a string or an array (a lone element must be effective), using default []'],
            ['funGetUrl', 'x-fun', 'a function, using default null'],
            ['funPageWait', 'x-fun', 'a function, using default null'],
            ['rejectOnPageError', 'true', 'a boolean, using default false'],
            ['retry', 'x-retry', 'an integer from 1 to 4294967295, using default 3'],
            ['funRetry', 'x-fun', 'a function, using default null'],
            ['timeout', -1, 'a positive number not greater than 2147483647, using default null'],
            ['onTrace', 'x-fun', 'a function, using default null'],
            ['logDetail', 'true', 'a boolean, using default false'],
            ['writeError', 'y', 'a boolean, using default false'],
        ]

        for (let [key, v, tail] of keys) {
            it(`${key}: debug為true時警告一次, 未給debug時不警告`, async function() {
                let warns = []
                let funLog = (msg) => {
                    warns.push(msg)
                }
                let r = await draw(base({ [key]: v, funLog }))
                assert.strict.equal(r.ok, true, r.e)
                assert.strict.deepStrictEqual(warns, [])
                let r2 = await draw(base({ [key]: v, funLog, debug: true }))
                assert.strict.equal(r2.ok, true, r2.e)
                assert.strict.equal(warns.length, 1, JSON.stringify(warns))
                assert.strict.equal(warns[0], `[w-html2png] invalid opt.${key}: must be ${tail}`)
            })
        }

        it('funLog: debug為true時於console.warn警告一次, 未給debug時不警告', async function() {
            //spec: R24: 本身即警告之出口, 無效時改用console.warn
            let warns = []
            let warn0 = console.warn
            console.warn = (...args) => {
                warns.push(args)
            }
            try {
                let r = await draw(base({ funLog: 'x-fun' }))
                assert.strict.equal(r.ok, true, r.e)
                assert.strict.deepStrictEqual(warns, [])
                let r2 = await draw(base({ funLog: 'x-fun', debug: true }))
                assert.strict.equal(r2.ok, true, r2.e)
            }
            finally {
                console.warn = warn0
            }
            assert.strict.deepStrictEqual(warns.map((v) => v[0]), ['[w-html2png] invalid opt.funLog: must be a function, using default null'])
        })

        it('onTrace、logDetail、funLog給null或undefined -> 視為未給, debug為true時亦不警告', async function() {
            let warns = []
            let warn0 = console.warn
            console.warn = (...args) => {
                warns.push(args)
            }
            try {
                for (let v of [null, undefined]) {
                    let r = await draw(base({ onTrace: v, logDetail: v, funLog: v, debug: true }))
                    assert.strict.equal(r.ok, true, r.e)
                }
            }
            finally {
                console.warn = warn0
            }
            assert.strict.deepStrictEqual(warns, [])
        })

    })

    describe('funPageWait: 產生器函數視為給了而無效(R24、R18第4點)', function() {

        let waitArgs = () => env.launches[env.launches.length - 1].pages[0].waitArgs

        //spec: 產生器函數呼叫後只回傳迭代器, 不能判定完成: 改用預設(不等待), debug為true時警告一次
        let gens = [
            ['function*', function* () {}],
            ['async function*', async function* () {}],
            ['方法形式', { * f() {} }.f],
            ['產生器函數之Proxy', new Proxy(function* () {}, {})],
        ]
        for (let [name, f] of gens) {
            it(`${name}: 不於頁面內執行, 照常出圖; debug為true時警告一次`, async function() {
                let warns = []
                let funLog = (msg) => {
                    warns.push(msg)
                }
                let r = await draw(base({ funPageWait: f, funLog }))
                assert.strict.equal(r.ok, true, r.e)
                assert.strict.equal(waitArgs().length, 0)
                assert.strict.deepStrictEqual(warns, [])
                let r2 = await draw(base({ funPageWait: f, funLog, debug: true }))
                assert.strict.equal(r2.ok, true, r2.e)
                assert.strict.equal(waitArgs().length, 0)
                assert.strict.deepStrictEqual(warns, ['[w-html2png] invalid opt.funPageWait: must be a function that is not a generator function, using default null'])
            })
        }

        //spec: 其餘函數照舊於頁面內執行, 不警告
        for (let [name, f] of [['一般函數', function() {}], ['箭頭函數', () => true], ['非同步函數', async () => true]]) {
            it(`${name}: 於頁面內執行一次, 不警告`, async function() {
                let warns = []
                let r = await draw(base({ funPageWait: f, debug: true, funLog: (msg) => warns.push(msg) }))
                assert.strict.equal(r.ok, true, r.e)
                assert.strict.equal(waitArgs().length, 1)
                assert.strict.equal(waitArgs()[0].fn === f, true)
                assert.strict.deepStrictEqual(warns, [])
            })
        }

        //spec: 無法讀取原型者(已撤銷之Proxy)不屬產生器函數, 照舊為該步驟失敗, 不靜默略過等待
        it('已撤銷之函數Proxy: 該步驟失敗, 不改為不等待', async function() {
            let { proxy, revoke } = Proxy.revocable(() => true, {})
            revoke()
            let r = await draw(base({ funPageWait: proxy, funLog: () => {} }))
            assert.strict.deepStrictEqual(r, { ok: false, e: 'funPageWait failed (TypeError) in fun(page)\n' })
        })

    })

    describe('opt.funLog之兩種呼叫(R24、R23)', function() {

        //spec: JSDoc之opt.funLog: 無效值之警告為(msg, { fn, reason, key }), 步驟失敗之診斷為(label, safe, detail)
        it('無效值之警告給2個引數, 步驟失敗之診斷給3個引數', async function() {
            let calls = []
            env.cfg.screenshot = 'reject'
            let r = await draw(base({ writeError: 'y', debug: true, funLog: (...args) => calls.push(args) }))
            assert.strict.equal(r.ok, false)
            assert.strict.deepStrictEqual(calls.map((v) => v.length), [2, 3])
            assert.strict.equal(calls[0][0], '[w-html2png] invalid opt.writeError: must be a boolean, using default false')
            assert.strict.deepStrictEqual(calls[0][1], { fn: 'w-html2png', reason: 'invalid', key: 'writeError' })
            assert.strict.equal(calls[1][0], 'w-html2png: page.screenshot() failed')
            assert.strict.deepStrictEqual(calls[1][1], { step: 'page.screenshot()', attempt: 1, errType: 'Error' })
            assert.strict.equal(calls[1][2] instanceof Error, true)
        })

    })

    describe('stylesHead、scriptsHead、execJsHead、execJsPost: 只有一個元素而該元素無效之陣列視為無效(R24)', function() {

        //spec: R24: 單一無效元素之陣列(wsemi isearr之判定)改用[], 不注入任何標籤或程式; 空陣列即預設; 兩個以上元素者逐一插入
        let pageOf = async (o) => {
            let seen = []
            env.cfg.screenshot = (pg) => {
                seen.push(pg.html)
                return Buffer.from('fake-png')
            }
            for (let b of env.launches) {
                b.cfg.screenshot = env.cfg.screenshot //常駐模式重用之瀏覽器, 其cfg為啟動時之複本
            }
            let r = await draw(base(o))
            assert.strict.equal(r.ok, true, r.e)
            return seen[0]
        }
        let pageAlive = (o) => pageOf({ mode: 'alive', ...o }) //多案共用同一瀏覽器, 免逐次啟動

        for (let key of ['stylesHead', 'scriptsHead', 'execJsHead', 'execJsPost']) {
            it(`${key}: [''], [null], [{}]之頁面同未給, debug時警告; 空陣列不警告`, async function() {
                let plain = await pageOf({})
                for (let v of [[''], [null], [{}]]) {
                    let warns = []
                    getOptReader.resetWarned()
                    let g = await pageOf({ [key]: v, debug: true, funLog: (m) => warns.push(m) })
                    assert.strict.equal(g, plain, label(v))
                    assert.strict.equal(warns.length, 1, JSON.stringify(warns))
                }
                let warns = []
                getOptReader.resetWarned()
                assert.strict.equal(await pageOf({ [key]: [], debug: true, funLog: (m) => warns.push(m) }), plain)
                assert.strict.deepStrictEqual(warns, [])
            })
        }

        //spec: R24: 元素須為字串或有限數字(網址另收URL物件); 任一元素不屬者整個鍵視為無效改用[], 不以原始之TypeError結束
        let bads = [
            ['Symbol', Symbol('x')],
            ['無原型之物件', Object.create(null)],
            ['undefined', undefined],
            ['null', null],
            ['{}', {}],
            ['NaN', NaN],
            ['Infinity', Infinity],
            ['true', true],
            ['bigint', 7n],
            ['巢狀陣列', ['b']],
            ['String物件', Object('b')],
            ['函數', () => 'b'],
            ['帶href之一般物件', { href: 'b' }],
            ['原型為URL之物件(讀href即拋錯)', Object.create(URL.prototype)],
        ]
        for (let [key, kind] of [
            ['stylesHead', 'a string, a number or a URL object'],
            ['scriptsHead', 'a string, a number or a URL object'],
            ['execJsHead', 'a string or a number'],
            ['execJsPost', 'a string or a number'],
        ]) {
            it(`${key}: 任一元素不是字串或數字 -> 整個鍵改用[], debug時警告一次並指出該元素之序號`, async function() {
                let plain = await pageAlive({})
                let arrs = bads.flatMap(([name, v]) => [[name, [v], 0], [name, ['a', v], 1], [name, [v, 'a'], 0]])
                if (key.startsWith('exec')) {
                    arrs.push(['URL物件', ['a', new URL('http://h/b')], 1])
                }
                for (let [name, arr, i] of arrs) {
                    let warns = []
                    getOptReader.resetWarned()
                    let g = await pageAlive({ [key]: arr, debug: true, funLog: (m) => warns.push(m) })
                    assert.strict.equal(g, plain, `${name}[${i}]`)
                    assert.strict.deepStrictEqual(warns, [`[w-html2png] invalid opt.${key}[${i}]: must be ${kind}, using default []`], name)
                }
            })

            it(`${key}: 空字串或只有空白之元素略過, 其餘照插入, 不警告`, async function() {
                let warns = []
                let g = await pageAlive({ [key]: ['', 'a', '  ', '\n\t', 5], debug: true, funLog: (m) => warns.push(m) })
                let g0 = await pageAlive({ [key]: ['a', '5'] })
                assert.strict.equal(g, g0) //數字照字串使用
                assert.strict.equal(g0.includes(key.startsWith('exec') ? '<script>a</script>' : '="a"'), true) //前提: 有效元素確有插入
                assert.strict.equal(await pageAlive({ [key]: ['', ' '] }), await pageAlive({}))
                assert.strict.deepStrictEqual(warns, [])
            })
        }

        it('只有空白之execJsHead與execJsPost字串不插入程式', async function() {
            let plain = await pageAlive({})
            for (let v of ['', '  ', '\n']) {
                assert.strict.equal(await pageAlive({ execJsHead: v, execJsPost: v }), plain, label(v))
            }
        })

        it('URL物件取其網址', async function() {
            let g = await pageAlive({ stylesHead: [new URL('http://h/a.css')], scriptsHead: ['b.js', new URL('http://h/a.js')] })
            assert.ok(g.includes('<link href="http://h/a.css" rel="stylesheet" />'), g)
            assert.ok(g.includes('<script src="b.js"></script>'), g)
            assert.ok(g.includes('<script src="http://h/a.js"></script>'), g)
        })

        it('URL物件覆寫toString(拋錯或回傳他值) -> 插入者為其href', async function() {
            //spec: R24: 檢測之值即使用之值
            let bad = new URL('http://h/a.css')
            bad.toString = () => {
                throw new TypeError('MARK-TOSTRING-1927')
            }
            let other = new URL('http://h/a.js')
            other.toString = () => 'http://other/MARK-OTHER-1927.js'
            let g = await pageAlive({ stylesHead: [bad], scriptsHead: [other] })
            assert.ok(g.includes('<link href="http://h/a.css" rel="stylesheet" />'), g)
            assert.ok(g.includes('<script src="http://h/a.js"></script>'), g)
            assert.strict.equal(g.includes('MARK-OTHER-1927'), false)
        })

        it('URL物件之href只讀一次: 第二次起回傳他值者仍插入第一次所得', async function() {
            //spec: 同上
            let n = 0
            let u = new URL('http://h/a.css')
            Object.defineProperty(u, 'href', {
                get: () => {
                    n++
                    return n === 1 ? 'http://h/first.css' : 5
                },
            })
            let g = await pageAlive({ stylesHead: [u, 'b.css'] })
            assert.ok(g.includes('<link href="http://h/first.css" rel="stylesheet" /><link href="b.css" rel="stylesheet" />'), g)
            assert.strict.equal(n, 1)
        })

        it('同一個URL物件重複給(同一陣列內兩次, 及另一個選項) -> href仍只讀一次, 各處插入同一值', async function() {
            //spec: 同上
            let n = 0
            let u = new URL('http://h/a.css')
            Object.defineProperty(u, 'href', {
                get: () => {
                    n++
                    return `http://h/${n}.css`
                },
            })
            let g = await pageAlive({ stylesHead: [u, u], scriptsHead: [u, 'b.js'] })
            assert.ok(g.includes('<link href="http://h/1.css" rel="stylesheet" /><link href="http://h/1.css" rel="stylesheet" />'), g)
            assert.ok(g.includes('<script src="http://h/1.css"></script>\n<script src="b.js"></script>'), g)
            assert.strict.equal(n, 1)
        })

        it('兩個以上元素之陣列與單一有效元素照插入', async function() {
            let g = await pageOf({ stylesHead: ['a.css', 'a2.css'], scriptsHead: ['b.js'], execJsHead: ['c', ''], execJsPost: ['d'] })
            assert.ok(g.includes('<link href="a.css" rel="stylesheet" /><link href="a2.css" rel="stylesheet" />'), g)
            assert.ok(g.includes('<script src="b.js"></script>'), g)
            assert.ok(g.includes('<script>c</script>'), g)
            assert.ok(g.includes('<script>d</script>'), g)
        })

        it('字串之execJsHead與execJsPost照插入', async function() {
            //spec: R24: execJsHead、execJsPost之字串視為單一元素之陣列
            let g = await pageOf({ execJsHead: 'hh()', execJsPost: 'pp()' })
            assert.ok(g.includes('<script>hh()</script>'), g)
            assert.ok(g.includes('<script>pp()</script>'), g)
        })

    })

    describe('常駐模式(alive)之寬高與閒置關閉', function() {

        //spec: R21: width、height傳到頁面; R18: 閒置計時器只關閒置之瀏覽器, 繪圖中不關
        it('width與height傳到頁面', async function() {
            let vps = []
            env.cfg.screenshot = (pg) => {
                vps.push(pg.viewport)
                return Buffer.from('fake-png')
            }
            let r = await settle(WHtml2png(123, 45, 1, html, base({ mode: 'alive' })))
            assert.strict.equal(r.ok, true, r.e)
            assert.strict.deepStrictEqual(vps, [{ width: 123, height: 45 }])
        })

        it('繪圖超過閒置時間仍不關閉瀏覽器, 完成後閒置到期才關閉', async function() {
            mock.timers.enable({ apis: ['setTimeout'] })
            try {
                let started = null
                let pmStarted = new Promise((resolve) => {
                    started = resolve
                })
                let release = null
                let pmRelease = new Promise((resolve) => {
                    release = resolve
                })
                env.cfg.screenshot = () => {
                    started()
                    return pmRelease
                }
                let pm = draw(base({ mode: 'alive' }))
                await pmStarted
                mock.timers.tick(60 * 60 * 1000 + 1)
                await new Promise((resolve) => setImmediate(resolve)) //若有到期之閒置計時器, 其closeGen經微任務呼叫browser.close()
                assert.strict.equal(env.launches[0].calls.close, 0)
                release(Buffer.from('fake-png'))
                let r = await pm
                assert.strict.equal(r.ok, true, r.e)
                mock.timers.tick(60 * 60 * 1000 + 1)
                await new Promise((resolve) => setImmediate(resolve)) //closeGen經微任務呼叫browser.close()
                assert.strict.equal(env.launches[0].calls.close, 1)
            }
            finally {
                await WHtml2png.close()
                mock.timers.reset()
            }
        })

    })

    describe('跟進符號連結之檔案判定(fsIsFile followLink)', function() {

        //spec: R24: executablePath指向之檔、html暫存檔之判定跟進連結(同原statSync語意)
        //本機無權限建立檔案符號連結, 以fs.lstatSync回報「連結」注入(fsIsFile之預設相依為內建fs之方法)
        let asLink = (fpLink) => {
            let lstat0 = fs.lstatSync
            return mock.method(fs, 'lstatSync', (p, ...args) => {
                if (p === fpLink()) {
                    return { isFile: () => false, isSymbolicLink: () => true }
                }
                return lstat0(p, ...args)
            })
        }

        it('executablePath為指向檔案之連結 -> 接受', async function() {
            let stat0 = fs.statSync
            let fp = path.join(fdTest, 'link-chrome.exe')
            let m1 = asLink(() => fp)
            let m2 = mock.method(fs, 'statSync', (p, ...args) => stat0(p === fp ? exe : p, ...args))
            try {
                let r = await draw(base({ executablePath: fp }))
                assert.strict.equal(r.ok, true, r.e)
            }
            finally {
                m1.mock.restore()
                m2.mock.restore()
            }
        })

        it('funGetUrl之html暫存檔被換成連結 -> 仍刪除', async function() {
            let fpHtml = null
            let m1 = asLink(() => fpHtml)
            try {
                let r = await draw(base({
                    funGetUrl: (fp) => {
                        fpHtml = fp
                        return 'http://h/x'
                    },
                }))
                assert.strict.equal(r.ok, true, r.e)
            }
            finally {
                m1.mock.restore()
            }
            assert.strict.equal(fs.existsSync(fpHtml), false)
        })

    })

    describe('opt只讀自有屬性且每鍵只取一次(R24)', function() {

        //spec: dspec〈輸入參數之檢測機制〉V4、V11; §4: 不讓getTrace讀呼叫端之opt
        it('原型上之onTrace與funLog不被採用', async function() {
            let calls = []
            let warn0 = console.warn
            console.warn = () => {}
            env.cfg.screenshot = 'reject' //出圖失敗: 診斷出口會呼叫funLog
            try {
                // eslint-disable-next-line no-extend-native -- 本案即驗原型被汙染時之行為, finally內移除
                Object.prototype.onTrace = () => {
                    calls.push('onTrace')
                }
                // eslint-disable-next-line no-extend-native -- 同上
                Object.prototype.funLog = () => {
                    calls.push('funLog')
                }
                let r = await draw(base())
                assert.strict.equal(r.ok, false)
            }
            finally {
                delete Object.prototype.onTrace
                delete Object.prototype.funLog
                console.warn = warn0
            }
            assert.strict.deepStrictEqual(calls, [])
        })

        it('mode與debug之存取器各只被呼叫一次', async function() {
            let n = { mode: 0, debug: 0 }
            let o = base({ funLog: () => {} })
            for (let [k, v] of [['mode', 'single'], ['debug', false]]) {
                Object.defineProperty(o, k, {
                    enumerable: true,
                    get: () => {
                        n[k]++
                        return v
                    },
                })
            }
            let r = await draw(o)
            assert.strict.equal(r.ok, true, r.e)
            assert.strict.deepStrictEqual(n, { mode: 1, debug: 1 })
        })

    })

    describe('stylesHead、scriptsHead之網址以屬性值逸出(R24)', function() {

        //spec: htmlEncode(onlySymbols)逸出& < > " ' `, 瀏覽器解析屬性值後還原為原網址
        it('含雙引號與標籤字元之網址不跳出屬性', function() {
            let u = 'http://h/a"><script>x</script>?p=1&q=\'2`'
            let r = buildHtml({ html: '', stylesHead: [u], scriptsHead: [u] })
            let enc = 'http://h/a&#x22;&#x3E;&#x3C;script&#x3E;x&#x3C;/script&#x3E;?p=1&#x26;q=&#x27;2&#x60;'
            assert.ok(r.includes(`<link href="${enc}" rel="stylesheet" />`), r)
            assert.ok(r.includes(`<script src="${enc}"></script>`), r)
        })

        it('非ASCII與空白不轉為字元參照(只逸出符號)', function() {
            let u = 'http://h/中文 樣式.css'
            let r = buildHtml({ html: '', stylesHead: [u], scriptsHead: [u] })
            assert.ok(r.includes(`<link href="${u}" rel="stylesheet" />`), r)
            assert.ok(r.includes(`<script src="${u}"></script>`), r)
        })

        it('非字串之元素照字串化(URL物件取其網址)', function() {
            let r = buildHtml({ html: '', stylesHead: [new URL('http://h/a.css')], scriptsHead: [new URL('http://h/a.js'), 5] })
            assert.ok(r.includes('<link href="http://h/a.css" rel="stylesheet" />'), r)
            assert.ok(r.includes('<script src="http://h/a.js"></script>'), r)
            assert.ok(r.includes('<script src="5"></script>'), r)
        })

    })

})
