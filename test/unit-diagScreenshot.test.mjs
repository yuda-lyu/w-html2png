import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import corpus from 'wsemi/src/_diagCases.mjs'
import WHtml2png from '../src/WHtml2png.mjs'
import { installFake, makeGate, makeTracer, FAKE_SCREENSHOT_ERROR } from './tools/fakeChromium.mjs'


//規則R23: 截圖失敗時reject固定訊息('page.screenshot() failed (錯誤類型[ 代碼])', 代碼僅於系統或Node錯誤碼時附上), 不含Playwright原錯誤之外來值; 原錯誤只經wsemi getDiag交opt.funLog(dspec〈診斷輸出與遮罩〉D1、D2、D5)
//以假playwright瀏覽器使截圖以含記號、路徑與網址帳密之錯誤結束(代表Playwright原錯誤)
let fdTest = path.resolve('./test/_tmp/diagScreenshot')
let html = '<div>x</div>'
let exe = process.execPath //executablePath只需為存在之檔案(w-playwright所呼叫之BrowserType已以setBrowserTypeForTest取代, 不會執行)
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))
let secrets = ['FAKE-SECRET-1079', '/home/fake-user', 'fake-pw-1079', 'captureScreenshot', 'Protocol error']
let call = (opt) => WHtml2png(100, 50, 1, html, { executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest, ...opt })

//captureConsole, 暫換console之各通道, 收集其引數(以JSON字串化供比對), 回傳{ calls, restore }
let captureConsole = () => {
    let calls = []
    let keep = {}
    for (let k of ['log', 'warn', 'error', 'info']) {
        keep[k] = console[k]
        console[k] = (...args) => {
            calls.push([k, ...args])
        }
    }
    return {
        calls,
        restore: () => {
            for (let k of Object.keys(keep)) {
                console[k] = keep[k]
            }
        },
    }
}
let text = (v) => {
    try {
        return v instanceof Error ? `${v.name}: ${v.message}` : JSON.stringify(v)
    }
    catch (err) {
        return '(unprintable)'
    }
}


describe('unit-diagScreenshot', function() {

    this.timeout(60000)

    let env = null

    before(function() {
        assert.ok(secrets.every((s) => FAKE_SCREENSHOT_ERROR.includes(s)), '前提: 假原錯誤含各記號')
    })

    after(function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    beforeEach(function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        fs.mkdirSync(fdTest, { recursive: true })
        env = installFake({ screenshot: 'reject' })
    })

    afterEach(async function() {
        await env.releaseAll()
        await WHtml2png.close()
        env.restore()
    })

    for (let mode of ['single', 'alive']) {

        it(`${mode}: 截圖失敗reject固定訊息, 不含原錯誤之外來值; 原錯誤只交opt.funLog`, async function() {
            let logs = []
            let funLog = (label, safe, detail) => {
                logs.push({ label, safe, detail })
            }
            let cap = captureConsole()
            let r = null
            try {
                r = await settle(call({ mode, funLog }))
            }
            finally {
                cap.restore()
            }
            assert.strict.equal(r.ok, false)
            assert.strict.equal(r.e, 'page.screenshot() failed (Error) in fun(page)\n') //R23: 固定訊息(錯誤類型), 錨點同其他頁面步驟
            for (let s of secrets) {
                assert.strict.equal(r.e.includes(s), false, `reject should not include [${s}]`) //R23: 不含原錯誤之外來值
            }

            //funLog: 恰一次, label與safe為固定詞彙與安全摘要, detail為原錯誤(遮罩後之副本)
            assert.strict.equal(logs.length, 1)
            assert.strict.equal(logs[0].label, 'w-html2png: page.screenshot() failed')
            assert.strict.deepStrictEqual(logs[0].safe, { step: 'page.screenshot()', attempt: 1, errType: 'Error' }) //D2: 安全摘要
            assert.strict.equal(logs[0].detail instanceof Error, true)
            assert.strict.equal(logs[0].detail.message.includes('FAKE-SECRET-1079'), true) //R23: 原錯誤交funLog
            assert.strict.equal(logs[0].detail.message.includes('fake-pw-1079'), false) //D3/maskDiagCopy: 網址帳密仍遮
            assert.strict.deepStrictEqual(cap.calls, []) //給了funLog時不寫console(getDiag之出口規則)
        })

    }

    it('未給funLog: console只輸出固定詞彙與安全摘要(不含原錯誤), reject同為固定訊息', async function() {
        let cap = captureConsole()
        let r = null
        try {
            r = await settle(call({ mode: 'single' }))
        }
        finally {
            cap.restore()
        }
        assert.strict.equal(r.e, 'page.screenshot() failed (Error) in fun(page)\n')
        assert.strict.equal(cap.calls.length, 1)
        assert.strict.deepStrictEqual(cap.calls[0], ['warn', 'w-html2png: page.screenshot() failed', { step: 'page.screenshot()', attempt: 1, errType: 'Error' }]) //D2: 預設只輸出安全摘要
        let all = cap.calls.map((c) => c.map(text).join(' ')).join('\n')
        for (let s of secrets) {
            assert.strict.equal(all.includes(s), false, `console should not include [${s}]`)
        }
    })

    it('writeError: 錯誤檔內容同reject之固定訊息, 不含原錯誤', async function() {
        let r = await settle(call({ mode: 'single', writeError: true, funLog: () => {} }))
        assert.strict.equal(r.ok, false)
        assert.strict.equal(r.e, 'page.screenshot() failed (Error) in fun(page)\n') //寫錯誤檔成功者, reject不附「can not write error file」(h2p1105 mutcheck M076補案)
        let fns = fs.readdirSync(fdTest).filter((v) => /^err_.*_all\.json$/.test(v))
        assert.strict.equal(fns.length, 1)
        let c = fs.readFileSync(path.join(fdTest, fns[0]), 'utf8')
        assert.strict.equal(c, 'page.screenshot() failed (Error) in fun(page)\n')
    })

    it('依retry重試: 每次失敗各交funLog一次(attempt遞增), reject為最後一次之固定訊息', async function() {
        this.timeout(120000) //重試前等待5秒
        let logs = []
        let r = await settle(call({ mode: 'single', retry: 2, funLog: (label, safe) => logs.push(safe.attempt) }))
        assert.strict.equal(r.e, 'page.screenshot() failed (Error) in fun(page)\n')
        assert.strict.deepStrictEqual(logs, [1, 2])
    })

    it('截圖成功時不呼叫funLog、不寫console(不影響有效輸入之出圖)', async function() {
        env.cfg.screenshot = 'ok'
        let logs = []
        let cap = captureConsole()
        let r = null
        try {
            r = await settle(call({ mode: 'single', funLog: (...a) => logs.push(a) }))
        }
        finally {
            cap.restore()
        }
        assert.strict.equal(r.ok, true, r.e)
        assert.strict.equal(r.v, Buffer.from('fake-png').toString('base64'))
        assert.strict.deepStrictEqual(logs, [])
        assert.strict.deepStrictEqual(cap.calls, [])
        assert.strict.deepStrictEqual(env.launches[0].pages[0].screenshotOpts, { timeout: 60000 }) //R23: 截圖步驟之playwright逾時延長為60秒
    })

    it('opt.logDetail為true且未給funLog: console改以遮罩後之原錯誤(網址帳密已遮)取代安全摘要輸出, reject仍為固定訊息', async function() {
        let cap = captureConsole()
        let r = null
        try {
            r = await settle(call({ mode: 'single', logDetail: true }))
        }
        finally {
            cap.restore()
        }
        assert.strict.equal(r.e, 'page.screenshot() failed (Error) in fun(page)\n') //R23: 固定訊息不因logDetail而改變
        assert.strict.equal(cap.calls.length, 1)
        assert.strict.equal(cap.calls[0][0], 'warn')
        assert.strict.equal(cap.calls[0][1], 'w-html2png: page.screenshot() failed')
        assert.strict.equal(cap.calls[0].length, 3) //D2/README: logDetail時console為(label, detail), 以細節取代安全摘要
        let detail = cap.calls[0].find((v) => v instanceof Error)
        assert.ok(detail, 'console should carry the (masked) original error') //D2: opt.logDetail還原細節
        assert.strict.equal(detail.message.includes('FAKE-SECRET-1079'), true)
        assert.strict.equal(detail.message.includes('fake-pw-1079'), false) //D3: 網址帳密仍遮
    })

    it('已逾時被放棄之嘗試, 其截圖於其後才失敗: 不交funLog、不寫console(呼叫端已得逾時訊息)', async function() {
        let gate = null
        env.cfg.screenshot = () => {
            gate = makeGate()
            return gate.pm //截圖卡住, 待測試放行
        }
        let tr = makeTracer()
        let logs = []
        let cap = captureConsole()
        let r = null
        try {
            //timeout涵蓋整次嘗試(啟動、開頁、載入、截圖), 而閘門於截圖步驟才建立; 1000ms於全機CPU滿載時前段步驟即逾時(2026-12-12 發布中止), 改5000ms留餘裕
            r = await settle(call({ mode: 'alive', timeout: 5000, funLog: (...a) => logs.push(a), onTrace: tr.onTrace }))
            assert.ok(gate, `前提未成立: 逾時前未進入截圖步驟(得 ${r.e}), 本案所測之「截圖於逾時後才失敗」無從發生`) //前提自驗: 非截圖步驟之逾時不得以TypeError呈現
            gate.reject(new Error('late screenshot failure FAKE-SECRET-1079'))
            await tr.wait('step', (e) => e.step === 'page.close()') //被放棄之嘗試已越過截圖之錯誤處置(同步執行)而進入收尾
        }
        finally {
            cap.restore()
        }
        assert.strict.equal(r.e, 'timeout[5000ms] in page.screenshot()') //R17: 呼叫端得逾時訊息
        assert.strict.deepStrictEqual(logs, []) //R23: 已逾時被放棄者不回報
        assert.strict.deepStrictEqual(cap.calls, [])
    })

    describe('wsemi共用語料(dspec〈診斷輸出與遮罩〉D5)之接線案: 語料之輸入經本套件真實呼叫點(page.screenshot()拋出該值)', function() {

        //適用之wire案: T07(字串含Bearer、token=等憑證樣式)、K09(物件之憑證鍵名, 未登錄之秘密)、P01(存取器屬性不執行)經funLog之detail; C01(系統錯誤碼)經reject之錯誤類型與代碼及safe
        //其餘wire案以已登錄之秘密為前提(語料以getDiagSecrets(ctx.src())登錄; 本套件之getDiag未宣告秘密來源)、依宣告之codes/types(C14之sqlstate)、或測本套件未使用之函數(maskDiagErr、genDiagFunLog、getDiagSecrets), 不適用
        let caseOf = (id) => {
            let c = corpus.cases.find((v) => v.id === id)
            assert.ok(c && c.wire, `corpus wire case ${id} must exist`) //語料改版令wire案消失時先紅, 不致靜默略過
            return c
        }
        let runWith = async (value) => {
            env.cfg.screenshot = () => {
                throw value
            }
            let logs = []
            let r = await settle(call({ mode: 'single', funLog: (label, safe, detail) => logs.push({ label, safe, detail }) }))
            return { r, logs }
        }

        for (let [id, type] of [['T07', 'string'], ['K09', 'object'], ['P01', 'object']]) {
            it(`${id}: funLog之detail符合語料期望, reject為固定訊息(${type})`, async function() {
                let c = caseOf(id)
                let ctx = corpus.mkCtx({ util: true })
                let { r, logs } = await runWith(c.make(ctx))
                assert.strict.equal(logs.length, 1)
                assert.strict.equal(corpus.verify(c, logs[0].detail, ctx), null) //D5: 語料之期望(憑證遮罩)於本套件之出口成立
                assert.strict.equal(r.e, `page.screenshot() failed (${type}) in fun(page)\n`) //R23: 固定訊息(錯誤類型)
                assert.strict.deepStrictEqual(logs[0].safe, { step: 'page.screenshot()', attempt: 1, errType: type }) //D2: 安全摘要
                assert.ok(ctx.extra.every((s) => !r.e.includes(s)), 'reject must not carry unregistered credential values') //D3
            })
        }

        it('C01: 系統錯誤碼收入reject之固定訊息與safe之errCode, 符合語料期望', async function() {
            let c = caseOf('C01')
            let ctx = corpus.mkCtx({ util: true })
            let briefs = []
            for (let err of c.make(ctx)) {
                let { r, logs } = await runWith(err)
                assert.strict.equal(r.e, `page.screenshot() failed (Error ${err.code}) in fun(page)\n`) //R23: 固定訊息(錯誤類型 代碼)
                assert.strict.equal(logs.length, 1)
                briefs.push({ errType: logs[0].safe.errType, errCode: logs[0].safe.errCode })
            }
            assert.strict.equal(corpus.verify(c, briefs, ctx), null) //D5: 代碼之收錄符合語料期望
        })

    })

})
