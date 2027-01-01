import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { fileURLToPath } from 'url'
import WHtml2png from '../src/WHtml2png.mjs'
import errToMsg from '../src/errToMsg.mjs'
import runChild from './tools/child.mjs'
import { setBinEnv } from './tools/binEnv.mjs'
import { settledRun } from './tools/settledRun.mjs'
import { installFake } from './tools/fakeChromium.mjs'


//規則R6: reject一律字串且保留原因、去除終端控制碼、沒有內容者為固定詞彙、寫錯誤檔失敗不覆蓋原因; 規則R15: 給executablePath時不限平台
let fdTest = path.resolve('./test/_tmp/errors')
let fpChild = fileURLToPath(new URL('./tools/childDraw.mjs', import.meta.url))
let fpFakePlatform = fileURLToPath(new URL('./tools/fakePlatform.mjs', import.meta.url))
let fpSrc = fileURLToPath(new URL('../src/WHtml2png.mjs', import.meta.url))


describe('unit-errors', function() {

    let restoreBin = null

    before(async function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        fs.mkdirSync(fdTest, { recursive: true })
        if (process.platform === 'win32') {
            restoreBin = await setBinEnv('errorsMirror') //套件自帶之chrome由本機鏡像經ensureBins取得, 不連外網
        }
    })

    after(function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        if (restoreBin) {
            restoreBin()
        }
    })

    it('errToMsg: Error, string, number, symbol and object keep their content', function() {
        let e = new Error('x')
        e.message = 123
        for (let [v, msg] of [
            [new Error('e1'), 'e1'],
            [new Error('outer', { cause: new Error('inner') }), 'outer'],
            ['s1', 's1'],
            [' a\nb ', ' a\nb '],
            [0, '0'],
            [false, 'false'],
            [Symbol('s'), 'Symbol(s)'],
            [e, '123'],
            [{ message: 'm1', code: 'E1' }, 'm1'],
            [{ message: null }, 'null'],
            [{ code: 'E1', detail: 'd1' }, '{"code":"E1","detail":"d1"}'],
            [new Error('', { cause: new Error('inner') }), 'inner'],
        ]) {
            assert.strict.equal(errToMsg(v), msg)
        }
    })

    it('errToMsg: values without content give a fixed text', function() {
        for (let v of [undefined, null, NaN, '', new Error('')]) {
            assert.strict.equal(errToMsg(v), 'unknown error')
        }
    })

    it('errToMsg: terminal control sequences are removed, other text is kept', function() {
        for (let [v, msg] of [
            ['a\u001b[2mb\u001b[22mc', 'abc'],
            [new Error('\u001b[31mred\u001b[39m text'), 'red text'],
            ['\u001b[2K\u001b[1Gline', 'line'],
            ['\u001b[?25lx', 'x'],
            ['\u001b[38:5:1mx', 'x'],
            ['\u001b]8;;http://x.example\u0007link\u001b]8;;\u0007', 'link'],
            ['\u001b[31m\u001b[39m', 'unknown error'],
            ['a[31mb [2K', 'a[31mb [2K'],
        ]) {
            assert.strict.equal(errToMsg(v), msg)
        }
    })

    it('errToMsg: values that cannot be read give a string and do not throw', function() {
        let pr = Proxy.revocable({}, {})
        pr.revoke()
        let getter = Object.defineProperty({}, 'message', {
            enumerable: true,
            get() {
                throw new Error('getter')
            },
        })
        let msgObj = {
            toString() {
                throw new Error('toString')
            },
        }
        for (let v of [pr.proxy, getter, { message: msgObj }, Object.create(null)]) {
            let r = errToMsg(v)
            assert.strict.equal(typeof r, 'string')
            assert.ok(r !== '')
        }
    })

    it('Symbol in stylesHead: the whole key is ignored and the page is still drawn', async function() {
        let fpDummy = path.join(fdTest, 'dummy2.exe')
        fs.writeFileSync(fpDummy, 'x')
        let pages = []
        let env = installFake({
            pid: null,
            screenshot: (pg) => {
                pages.push(pg.html)
                return Buffer.from('fake-png')
            },
        })
        try {
            for (let stylesHead of [[], ['a.css'], [Symbol('x')], ['a.css', Symbol('x')]]) {
                await WHtml2png(100, 50, 1, '<div>x</div>', { executablePath: fpDummy, retry: 1, stylesHead })
            }
        }
        finally {
            env.restore()
        }
        assert.strict.equal(pages.length, 4)
        assert.strict.equal(pages[1].includes('a.css'), true) //對照: 有效之stylesHead確有插入
        assert.strict.equal(pages[2], pages[0])
        assert.strict.equal(pages[3], pages[0])
    })

    it('rejectOnPageError: page errors are kept when waiting fails', async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        this.timeout(600000) //只防懸置: 前提(於等待上限內完成載入)不成立時至多再做兩次
        let { v: err } = await settledRun(async (onTrace) => {
            let e0 = null
            await WHtml2png(100, 50, 1, '<div>x</div>', {
                retry: 1,
                rejectOnPageError: true,
                execJsPost: 'throw new Error("boom-before-wait")',
                onTrace,
                funPageWait: () => {
                    return window.notDefinedFlag.ready
                },
            }).catch((e) => {
                e0 = e
            })
            return e0
        })
        assert.strict.equal(typeof err, 'string')
        assert.ok(err.includes('boom-before-wait') && err.includes('pageerror'), err)
    })

    it('invalid executablePath rejects with string', async function() {
        let err = null
        await WHtml2png(100, 50, 1, '<div>x</div>', { executablePath: path.join(fdTest, 'not-exist.exe') }).catch((e) => {
            err = e
        })
        assert.strict.equal(typeof err, 'string')
        assert.ok(err.includes('invalid opt.executablePath'), err)
    })

    it('funGetUrl rejecting with a string keeps the reason', async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let err = null
        await WHtml2png(100, 50, 1, '<div>x</div>', { retry: 1, fdHtml: path.join(fdTest, 'html'), funGetUrl: () => Promise.reject('my-reason-str') }).catch((e) => {
            err = e
        })
        assert.strict.equal(typeof err, 'string')
        assert.ok(err.includes('my-reason-str') && err.includes('funGetUrl'), err)
    })

    it('writeError failing to write does not override the original reason', async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let fpFile = path.join(fdTest, 'iam-a-file')
        fs.writeFileSync(fpFile, 'x')
        let err = null
        await WHtml2png(100, 50, 1, '<div>x</div>', {
            retry: 1,
            writeError: true,
            fdErr: path.join(fpFile, 'sub'),
            fdHtml: path.join(fdTest, 'html'),
            funGetUrl: () => {
                throw new Error('orig-reason')
            }
        }).catch((e) => {
            err = e
        })
        assert.strict.equal(typeof err, 'string')
        assert.ok(err.includes('orig-reason'), err)
        assert.ok(err.includes('can not write error file'), err)
    })

    it('non-windows without executablePath rejects with platform message', async function() {
        let r = await runChild(fpChild, { preload: [fpFakePlatform], env: { FAKE_PLATFORM: 'linux', CHILD_CFG: JSON.stringify({ mod: fpSrc }) } })
        assert.ok(r.result, r.out.slice(-500))
        assert.strict.equal(r.result.ok, false)
        assert.ok(/operating system is not windows/.test(r.result.err), r.result.err)
        assert.ok(/executablePath/.test(r.result.err))
    })

    it('non-windows with executablePath passes the platform check', async function() {
        let fpDummy = path.join(fdTest, 'dummy-browser.exe')
        fs.writeFileSync(fpDummy, 'not a browser')
        let r = await runChild(fpChild, { preload: [fpFakePlatform], env: { FAKE_PLATFORM: 'linux', CHILD_CFG: JSON.stringify({ mod: fpSrc, opt: { executablePath: fpDummy, retry: 1 } }) } })
        assert.ok(r.result, r.out.slice(-500))
        assert.strict.equal(r.result.ok, false) //假執行檔必然啟動失敗
        assert.ok(!/operating system is not windows/.test(r.result.err), r.result.err)
        assert.ok(/strategy\.acquire/.test(r.result.err), r.result.err)
    })

})
