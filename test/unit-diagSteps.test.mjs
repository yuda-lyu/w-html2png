import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import wpw from 'w-playwright'
import WHtml2png from '../src/WHtml2png.mjs'
import { installFake, makeTracer, FAKE_STEP_ERROR } from './tools/fakeChromium.mjs'


//規則R23(h2p1105擴及同類站點): 截圖以外之各步驟失敗亦reject固定訊息('<步驟> failed (錯誤類型[ 代碼])' in <錨點>), 不含Playwright或Node原錯誤之外來值(記號、路徑、網址帳密); 原錯誤只經wsemi getDiag交opt.funLog(dspec〈診斷輸出與遮罩〉D1、D2), 使用端之回調與頁面錯誤保留其訊息而遮罩憑證(D3)
//規則R20第4點: 取得瀏覽器後不論流程如何結束(含掛事件拋錯而跳出頁面流程), 皆釋放本呼叫之瀏覽器或context, 已開之頁面亦關閉
//以假playwright瀏覽器之cfg.fail使各步驟以含記號、路徑與網址帳密之錯誤結束(代表Playwright原錯誤, 見fakeChromium之FAKE_STEP_ERROR)
let fdTest = path.resolve('./test/_tmp/diagSteps')
let html = '<div>x</div>'
let exe = process.execPath //executablePath只需為存在之檔案(w-playwright所呼叫之BrowserType已以setBrowserTypeForTest取代, 不會執行)
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))
let secrets = ['FAKE-SECRET-1105', '/home/fake-user', 'fake-pw-1105', 'Protocol error', 'Target.fake']
let call = (opt) => WHtml2png(100, 50, 1, html, { executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest, ...opt })

//captureConsole, 暫換console之各通道, 收集其引數, 回傳{ calls, restore }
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

//run, 以funLog收集診斷並攔console(給了funLog時console應無輸出), 回傳{ r, logs, cons }
let run = async (opt) => {
    let logs = []
    let funLog = (label, safe, detail) => {
        logs.push({ label, safe, detail })
    }
    let cap = captureConsole()
    let r = null
    try {
        r = await settle(call({ funLog, ...opt }))
    }
    finally {
        cap.restore()
    }
    return { r, logs, cons: cap.calls }
}

//noCwd, 執行f期間取工作目錄一律拋錯(如該資料夾已被刪除), 結束後還原
let noCwd = async (f) => {
    let keep = process.cwd
    process.cwd = () => {
        throw Object.assign(new Error('ENOENT: no such file or directory, uv_cwd MARK-CWD-1927'), { code: 'ENOENT' })
    }
    try {
        return await f()
    }
    finally {
        process.cwd = keep
    }
}

//assertNoSecret, reject不含原錯誤之外來值(R23)
let assertNoSecret = (s, extra = []) => {
    for (let v of [...secrets, ...extra]) {
        assert.strict.equal(s.includes(v), false, `reject should not include [${v}]: ${s}`)
    }
}

//assertLog, funLog之一筆: label為固定詞彙, safe為安全摘要, detail為原錯誤之遮罩副本(含記號而不含網址帳密)
let assertLog = (log, step, attempt = 1) => {
    assert.strict.equal(log.label, `w-html2png: ${step} failed`)
    assert.strict.deepStrictEqual(log.safe, { step, attempt, errType: 'Error' }) //D2: 安全摘要
    assert.strict.equal(log.detail instanceof Error, true)
    assert.strict.equal(log.detail.message.includes('FAKE-SECRET-1105'), true) //R23: 原錯誤交funLog
    assert.strict.equal(log.detail.message.includes('fake-pw-1105'), false) //D3: 網址帳密仍遮
}

//sites, 各步驟之注入點(cfg.fail之操作)、步驟名(訊息與label)、錨點與所需選項; modes為適用之模式
let sites = [
    { op: 'newContext', step: 'browser.newContext()', anchor: 'strategy.acquire' },
    { op: 'route', step: 'browser.newContext()', anchor: 'strategy.acquire' }, //攔截函式庫網址屬建立context之一部分
    { op: 'newPage', step: 'context.newPage()', anchor: 'context.newPage()' },
    { op: 'setViewportSize', step: 'page.setViewportSize()', anchor: 'fun(page)' },
    { op: 'setContent', step: 'page.setContent()', anchor: 'fun(page)' },
    { op: 'goto', step: 'page.goto()', anchor: 'fun(page)', opt: { funGetUrl: () => 'http://127.0.0.1:9/x' } },
    { op: 'waitForFunction', step: 'funPageWait', anchor: 'fun(page)', opt: { funPageWait: () => true } },
    { op: 'screenshot', step: 'page.screenshot()', anchor: 'fun(page)' },
    { op: 'pageClose', step: 'page.close()', anchor: 'page.close()' },
    { op: 'close', step: 'release()', anchor: 'release()', modes: ['single'] }, //alive之釋放只減使用數, 不會失敗
]


describe('unit-diagSteps', function() {

    this.timeout(60000)

    let env = null
    let keepUnlink = fs.unlinkSync

    before(function() {
        assert.ok(secrets.every((s) => FAKE_STEP_ERROR('x').includes(s)), '前提: 假原錯誤含各記號')
    })

    after(function() {
        fs.unlinkSync = keepUnlink
        fs.rmSync(fdTest, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    beforeEach(function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        fs.mkdirSync(fdTest, { recursive: true })
        fs.writeFileSync(path.join(fdTest, 'blocker'), 'x') //以檔案擋住其下之資料夾, 使寫檔以Node錯誤結束(訊息含路徑)
        env = installFake()
    })

    afterEach(async function() {
        fs.unlinkSync = keepUnlink
        await env.releaseAll()
        await WHtml2png.close()
        env.restore()
    })

    it('alive: 同時之呼叫共用一次失敗之啟動時, 原錯誤各交各的funLog一次', async function() {
        env.cfg.fail = { launch: true }
        let rs = await Promise.all([1, 2, 3].map(() => run({ mode: 'alive' })))
        assert.strict.equal(env.launchOpts.length, 1) //前提: 共用同一次啟動
        for (let { r, logs } of rs) {
            assert.strict.equal(r.e, '[E_LAUNCH] browser launch failed in strategy.acquire\n')
            assert.strict.equal(logs.length, 1)
            assertLog(logs[0], 'launch browser')
        }
    })

    it('啟動期間已逾時被放棄者, 其後啟動失敗不輸出診斷(其結果不採用)', async function() {
        env.cfg.prelaunch = 'gate'
        env.cfg.fail = { launch: true }
        let { r, logs } = await run({ mode: 'single', timeout: 100 })
        assert.strict.equal(r.e, 'timeout[100ms] in strategy.acquire') //前提: 於啟動期間逾時
        env.prelaunchGate.resolve()
        for (let i = 0; i < 5; i++) {
            await new Promise((resolve) => setImmediate(resolve))
        }
        assert.strict.equal(env.launchOpts.length, 1) //前提: 啟動已以失敗結束
        assert.strict.deepStrictEqual(logs, [])
    })

    for (let mode of ['single', 'alive']) {

        for (let s of sites) {
            if (s.modes && !s.modes.includes(mode)) {
                continue
            }

            it(`${mode}: ${s.op}失敗 -> reject為固定訊息'${s.step} failed (Error) in ${s.anchor}', 原錯誤只交funLog`, async function() {
                env.cfg.fail = { [s.op]: true }
                let { r, logs, cons } = await run({ mode, ...s.opt })
                assert.strict.equal(r.ok, false)
                assert.strict.equal(r.e, `${s.step} failed (Error) in ${s.anchor}\n`) //R23: 固定訊息(錯誤類型)
                assertNoSecret(r.e)
                assert.strict.equal(logs.length, 1) //R23: 原錯誤交funLog恰一次
                assertLog(logs[0], s.step)
                assert.strict.deepStrictEqual(cons, []) //給了funLog時不寫console
            })

        }

        it(`${mode}: 啟動瀏覽器失敗 -> reject仍為'[E_LAUNCH] …'之固定訊息, Playwright原錯誤只交funLog`, async function() {
            env.cfg.fail = { launch: true }
            let { r, logs, cons } = await run({ mode })
            assert.strict.equal(r.e, '[E_LAUNCH] browser launch failed in strategy.acquire\n') //R23: 對外不變
            assertNoSecret(r.e)
            assert.strict.equal(logs.length, 1)
            assertLog(logs[0], 'launch browser')
            assert.strict.deepStrictEqual(cons, [])
        })

        it(`${mode}: 啟動後之掛鉤(wpw.onBrowserCreated)失敗 -> reject為固定訊息, 掛鉤之原錯誤亦只交funLog`, async function() {
            let off = wpw.onBrowserCreated(() => {
                throw new Error(FAKE_STEP_ERROR('hook'))
            })
            try {
                let { r, logs, cons } = await run({ mode })
                assert.strict.equal(r.e, '[E_LAUNCH_HOOK] browser launch hook failed in strategy.acquire\n')
                assert.strict.equal(logs.length, 1)
                assertLog(logs[0], 'launch browser')
                assert.strict.deepStrictEqual(cons, [])
            }
            finally {
                off()
            }
        })

        it(`${mode}: 啟動前即被w-playwright拒絕(環境不支援) -> reject為固定訊息, 該拒絕之錯誤交funLog恰一次; 未給funLog時console只有標籤與安全摘要`, async function() {
            //spec: 規則R23規則5: 凡啟動瀏覽器之失敗, 不論來自哪一段皆記錄一則
            let keep = process.env.SELENIUM_REMOTE_URL
            process.env.SELENIUM_REMOTE_URL = 'http://127.0.0.1:9/' //w-playwright於啟動之前即以E_ENV拒絕, 不連線
            let x = null
            let y = null
            try {
                x = await run({ mode })
                y = await run({ mode, funLog: undefined })
            }
            finally {
                if (keep === undefined) {
                    delete process.env.SELENIUM_REMOTE_URL
                }
                else {
                    process.env.SELENIUM_REMOTE_URL = keep
                }
            }
            let msg = '[E_ENV] unsupported environment: SELENIUM_REMOTE_URL in strategy.acquire\n'
            assert.strict.deepStrictEqual([x.r.e, y.r.e], [msg, msg]) //R23: 對外不變
            assert.strict.equal(env.launchOpts.length, 0) //前提: 未走到啟動
            assert.strict.equal(x.logs.length, 1)
            assert.strict.equal(x.logs[0].label, 'w-html2png: launch browser failed')
            assert.strict.deepStrictEqual(x.logs[0].safe, { step: 'launch browser', attempt: 1, errType: 'Error' })
            assert.strict.equal(x.logs[0].detail instanceof Error, true)
            assert.strict.equal(x.logs[0].detail.message, 'unsupported environment: SELENIUM_REMOTE_URL')
            assert.strict.deepStrictEqual(x.cons, [])
            assert.strict.deepStrictEqual(y.cons, [['warn', 'w-html2png: launch browser failed', { step: 'launch browser', attempt: 1, errType: 'Error' }]])
        })

        it(`${mode}: 啟動瀏覽器失敗而未給funLog -> console只有固定詞彙與安全摘要, 不輸出原錯誤`, async function() {
            env.cfg.fail = { launch: true }
            let { r, cons } = await run({ mode, funLog: undefined })
            assert.strict.equal(r.e, '[E_LAUNCH] browser launch failed in strategy.acquire\n')
            assert.strict.deepStrictEqual(cons, [['warn', 'w-html2png: launch browser failed', { step: 'launch browser', attempt: 1, errType: 'Error' }]])
        })

        it(`${mode}: 截圖與page.close()皆失敗 -> 兩行皆為固定訊息, page.close()之原錯誤亦不入reject`, async function() {
            env.cfg.fail = { screenshot: true, pageClose: true }
            let { r, logs } = await run({ mode })
            assert.strict.equal(r.e, 'page.screenshot() failed (Error) in fun(page)\npage.close() failed (Error) in page.close()\n') //R23
            assertNoSecret(r.e)
            assert.strict.equal(logs.length, 2)
            assertLog(logs[0], 'page.screenshot()')
            assertLog(logs[1], 'page.close()')
        })

        it(`${mode}: 開頁後掛事件拋錯(跳出頁面流程) -> reject為固定訊息'exec failed (Error) in exec', 頁面已關閉且本呼叫之瀏覽器或context已釋放(R20第4點)`, async function() {
            env.cfg.fail = { on: true }
            let { r, logs } = await run({ mode })
            assert.strict.equal(r.e, 'exec failed (Error) in exec\n') //R23
            assertNoSecret(r.e)
            assert.strict.equal(logs.length, 1)
            assertLog(logs[0], 'exec')
            let b = env.launches[0]
            assert.strict.equal(b.pages.length, 1) //前提: 已開頁
            assert.strict.equal(b.pages[0].closed, true) //R20第4點: 已開之頁面關閉
            if (mode === 'single') {
                assert.strict.equal(b.calls.close, 1) //R20第4點: single釋放即關閉本呼叫之瀏覽器
                return
            }

            //alive: 釋放後使用數歸零, 被逐出時即關閉(未釋放者逐出時待其結束才關閉, busy為true)
            b.cfg.fail = null //清除該常駐瀏覽器之注入(其cfg為啟動時之複本), 其後之呼叫皆正常出圖
            let tr = makeTracer()
            for (let i = 2; i <= 9; i++) {
                let ri = await settle(WHtml2png(100, 50, i, html, { mode, executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest, onTrace: tr.onTrace }))
                assert.strict.equal(ri.ok, true, ri.e) //逐一使用相異之scale(2~9), 第9個使scale=1之context被逐出(上限8)
            }
            let ev = tr.of('context-evict').find((e) => e.scale === 1)
            assert.ok(ev, '前提: scale=1之context已被逐出')
            assert.strict.equal(ev.busy, false) //R20第4點: 拋錯跳出之呼叫亦已釋放
            assert.strict.equal(b.contexts.find((c) => c.opt.deviceScaleFactor === 1).closed, true)
        })

    }

    it('single: 開頁後掛事件拋錯 -> 先補關頁面(等其完成)才釋放本呼叫之瀏覽器', async function() {
        //spec: 規則R20第4點: 跳出頁面流程者於finally補關頁面後才釋放(h2p1105 mutcheck M179補案)
        env.cfg.fail = { on: true }
        let pm = run({ mode: 'single' })
        let b = await env.waitLaunch(1, pm)
        let pageClosedAtRelease = []
        let close0 = b.close.bind(b)
        b.close = (...args) => {
            pageClosedAtRelease.push(b.pages.map((p) => p.closed)) //釋放(關閉瀏覽器)當下各頁面是否已關閉
            return close0(...args)
        }
        let { r } = await pm
        assert.strict.equal(r.e, 'exec failed (Error) in exec\n') //前提: 經跳出頁面流程之路徑
        assert.strict.deepStrictEqual(pageClosedAtRelease, [[true]]) //R20第4點: 釋放時頁面已關閉
    })

    it('funGetUrl寫html暫存檔失敗 -> reject為固定訊息(錯誤類型 代碼), 不含路徑; 原錯誤交funLog', async function() {
        let fdHtml = path.join(fdTest, 'blocker', 'MARK-HTML-1105')
        let { r, logs } = await run({ mode: 'single', fdHtml, funGetUrl: () => 'http://127.0.0.1:9/x' })
        assert.strict.match(r.e, /^write html file for funGetUrl failed \(Error E[A-Z]+\) in write html file for funGetUrl\n$/) //R23: 固定訊息(錯誤類型 代碼)
        assertNoSecret(r.e, ['MARK-HTML-1105', 'blocker'])
        assert.strict.equal(logs.length, 1)
        assert.strict.equal(logs[0].label, 'w-html2png: write html file for funGetUrl failed')
        assert.strict.match(logs[0].safe.errCode, /^E[A-Z]+$/)
        assert.strict.match(logs[0].detail.message, /^E[A-Z]+: .*, mkdir /) //原錯誤交funLog(其引號內之路徑經wsemi遮罩)
        assert.strict.equal(env.launches.length, 0) //寫檔失敗即不啟動瀏覽器
    })

    it('fdHtml直接指向既有之檔案 -> 固定訊息之代碼為ENOTDIR, 該檔不變; 原錯誤交funLog', async function() {
        //spec: 規則R5、R23: 對外之代碼取wsemi所定者(上層資料夾之位置被檔案占用為ENOTDIR), 不取其cause之代碼
        let { r, logs, cons } = await run({ mode: 'single', fdHtml: path.join(fdTest, 'blocker'), funGetUrl: () => 'http://127.0.0.1:9/x' })
        assert.strict.equal(r.e, 'write html file for funGetUrl failed (Error ENOTDIR) in write html file for funGetUrl\n')
        assert.strict.equal(logs.length, 1)
        assert.strict.equal(logs[0].label, 'w-html2png: write html file for funGetUrl failed')
        assert.strict.deepStrictEqual(logs[0].safe, { step: 'write html file for funGetUrl', attempt: 1, errType: 'Error', errCode: 'ENOTDIR' })
        assert.strict.match(logs[0].detail.message, /^E[A-Z]+: .*, mkdir /) //細節仍為Node之原錯誤
        assert.strict.deepStrictEqual(cons, [])
        assert.strict.equal(fs.readFileSync(path.join(fdTest, 'blocker'), 'utf8'), 'x')
        assert.strict.equal(env.launches.length, 0)
    })

    it('fdErr直接指向既有之檔案 -> 附記之代碼為ENOTDIR, 該檔不變; 原錯誤交funLog', async function() {
        //spec: 同上
        env.cfg.fail = { screenshot: true }
        let { r, logs } = await run({ mode: 'single', writeError: true, fdErr: path.join(fdTest, 'blocker') })
        assert.strict.equal(r.e, 'page.screenshot() failed (Error) in fun(page)\ncan not write error file (Error ENOTDIR)\n')
        assert.strict.equal(logs.length, 2)
        assert.strict.equal(logs[1].label, 'w-html2png: write error file failed')
        assert.strict.deepStrictEqual(logs[1].safe, { step: 'write error file', errType: 'Error', errCode: 'ENOTDIR' })
        assert.strict.match(logs[1].detail.message, /^E[A-Z]+: .*, mkdir /)
        assert.strict.equal(fs.readFileSync(path.join(fdTest, 'blocker'), 'utf8'), 'x')
    })

    //onWriteHtml, 暫換fs.writeFileSync: 寫html暫存檔(whweb_)時改呼叫fn(fp, write0, args), 執行run後還原
    let onWriteHtml = async (fn, opt) => {
        let write0 = fs.writeFileSync
        fs.writeFileSync = (fp, ...args) => {
            if (String(fp).includes('whweb_')) {
                return fn(fp, write0, args)
            }
            return write0(fp, ...args)
        }
        try {
            return await run(opt)
        }
        finally {
            fs.writeFileSync = write0
        }
    }

    for (let mode of ['single', 'alive']) {
        it(`${mode}: 寫html暫存檔寫到一半失敗 -> 固定訊息, 已寫入之部分亦刪除, 不呼叫funGetUrl`, async function() {
            //spec: 規則R5: html暫存檔不論成敗皆由本次呼叫刪除
            let fps = []
            let n = 0
            let { r, logs } = await onWriteHtml((fp, write0) => {
                fps.push(fp)
                write0(fp, 'PARTIAL')
                throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC', syscall: 'write' })
            }, {
                mode,
                funGetUrl: () => {
                    n++
                    return 'http://127.0.0.1:9/x'
                },
            })
            assert.strict.equal(r.e, 'write html file for funGetUrl failed (Error ENOSPC) in write html file for funGetUrl\n')
            assert.strict.equal(fps.length, 1) //前提: 已寫入一部分
            assert.strict.equal(fs.existsSync(fps[0]), false)
            assert.strict.equal(n, 0)
            assert.strict.equal(logs.length, 1)
            assert.strict.equal(env.launches.length, 0)
        })
    }

    it('html暫存檔之路徑已有他檔 -> 不覆寫亦不刪除該檔, 固定訊息帶代碼EEXIST', async function() {
        //spec: 規則R5: 排他建立; 只刪自建者
        let fpKeep = null
        let { r, logs } = await onWriteHtml((fp, write0, args) => {
            fpKeep = fp
            write0(fp, 'OTHER') //寫入之前已由他方建立
            return write0(fp, ...args)
        }, { mode: 'single', funGetUrl: () => 'http://127.0.0.1:9/x' })
        assert.strict.equal(r.e, 'write html file for funGetUrl failed (Error EEXIST) in write html file for funGetUrl\n')
        assert.strict.equal(fs.readFileSync(fpKeep, 'utf8'), 'OTHER')
        assert.strict.equal(logs.length, 1)
        assert.strict.deepStrictEqual(logs[0].safe, { step: 'write html file for funGetUrl', attempt: 1, errType: 'Error', errCode: 'EEXIST' })
        assert.strict.equal(logs[0].detail instanceof Error, true) //R23規則5: 沒有Node原錯誤可取者, 細節為wsemi之錯誤
    })

    it('寫html暫存檔之步驟自身拋錯(取工作目錄失敗) -> 固定訊息帶其代碼, 該錯誤交funLog, 不呼叫funGetUrl', async function() {
        //spec: 規則R23: 各步驟之失敗皆為固定訊息, 原錯誤只交funLog
        let n = 0
        let fdHtml = path.relative(process.cwd(), fdTest) //相對路徑者須取工作目錄
        let { r, logs } = await noCwd(() => run({
            mode: 'single',
            fdHtml,
            funGetUrl: () => {
                n++
                return 'http://127.0.0.1:9/x'
            },
        }))
        assert.strict.equal(r.e, 'write html file for funGetUrl failed (Error ENOENT) in write html file for funGetUrl\n')
        assert.strict.equal(logs.length, 1)
        assert.strict.deepStrictEqual(logs[0].safe, { step: 'write html file for funGetUrl', attempt: 1, errType: 'Error', errCode: 'ENOENT' })
        assert.strict.equal(logs[0].detail.message.includes('MARK-CWD-1927'), true)
        assert.strict.equal(n, 0)
        assert.strict.equal(env.launches.length, 0)
        assert.strict.deepStrictEqual(fs.readdirSync(fdTest), ['blocker'])
    })

    for (let mode of ['single', 'alive']) {
        it(`${mode}: 取不到工作目錄而本次用不到fdHtml與fdErr -> 照常出圖`, async function() {
            //spec: 規則R24〈路徑於呼叫當時定案〉: 取不到工作目錄者, 用到該路徑之步驟才失敗
            let { r, logs } = await noCwd(() => run({ mode, fdHtml: undefined, fdErr: undefined }))
            assert.strict.equal(r.ok, true, r.e)
            assert.strict.deepStrictEqual(logs, [])
        })
    }

    it('取不到工作目錄而executablePath為相對路徑 -> 固定訊息, 不啟動瀏覽器', async function() {
        //spec: 規則R22: 不是既有檔案者之訊息為固定詞彙
        let executablePath = path.relative(process.cwd(), path.join(fdTest, 'no-such.exe'))
        let { r } = await noCwd(() => run({ mode: 'single', executablePath }))
        assert.strict.equal(r.e, 'invalid opt.executablePath: must be an existing file')
        assert.strict.equal(env.launches.length, 0)
    })

    it('交給funGetUrl之html暫存檔含本次之html', async function() {
        //spec: JSDoc之opt.funGetUrl: 傳入值為html暫存檔之路徑
        let got = null
        let { r } = await run({
            mode: 'single',
            funGetUrl: (fp) => {
                got = fs.readFileSync(fp, 'utf8')
                return 'http://127.0.0.1:9/x'
            },
        })
        assert.strict.equal(r.ok, true, r.e)
        assert.strict.equal(got.includes(html), true, got)
    })

    it('同時進行之兩次呼叫各用自己之html暫存檔, 互不刪除', async function() {
        //spec: 規則R5: 暫存檔名含該次呼叫之識別碼; 只刪自建者
        let fps = []
        let r2 = null
        let kept = null
        let { r } = await run({
            mode: 'single',
            funGetUrl: async (fp) => {
                fps.push(fp)
                r2 = await settle(call({ //第一次呼叫之暫存檔仍在時, 完成第二次呼叫
                    mode: 'single',
                    funGetUrl: (fp2) => {
                        fps.push(fp2)
                        return 'http://127.0.0.1:9/x'
                    },
                }))
                kept = fs.existsSync(fp)
                return 'http://127.0.0.1:9/x'
            },
        })
        assert.strict.deepStrictEqual([r.ok, r2.ok], [true, true], `${r.e} ${r2.e}`)
        assert.strict.equal(new Set(fps).size, 2)
        assert.strict.equal(kept, true)
        assert.strict.deepStrictEqual(fs.readdirSync(fdTest), ['blocker']) //兩次皆已刪除自己者
    })

    for (let [name, v] of [['undefined', undefined], ['空字串', ''], ['數字', 5], ['{}', {}], ['陣列', ['http://h/x']], ['URL物件', new URL('http://h/x')], ['false', false]]) {
        it(`funGetUrl回傳${name} -> 以固定訊息歸因於funGetUrl, 不啟動瀏覽器, 刪除html暫存檔`, async function() {
            //spec: JSDoc之opt.funGetUrl: 須回傳非空字串或null(或以其解決之Promise)
            for (let funGetUrl of [() => v, async () => v]) {
                let { r, logs } = await run({ mode: 'single', funGetUrl })
                assert.strict.equal(r.e, 'invalid return of opt.funGetUrl: must be a non-empty string or null in funGetUrl(fpHtml)\n')
                assert.strict.deepStrictEqual(logs, []) //無外部原錯誤
            }
            assert.strict.equal(env.launches.length, 0)
            assert.strict.deepStrictEqual(fs.readdirSync(fdTest), ['blocker'])
        })
    }

    it('funGetUrl回傳null -> 改以setContent載入', async function() {
        let { r } = await run({ mode: 'single', funGetUrl: async () => null })
        assert.strict.equal(r.ok, true, r.e)
        assert.strict.deepStrictEqual([env.launches[0].calls.setContent, env.launches[0].calls.goto], [1, 0])
    })

    it('writeError寫錯誤檔失敗 -> 附記為固定訊息(錯誤類型 代碼), 不含路徑; 原錯誤交funLog', async function() {
        env.cfg.fail = { screenshot: true }
        let fdErr = path.join(fdTest, 'blocker', 'MARK-ERR-1105')
        let { r, logs } = await run({ mode: 'single', writeError: true, fdErr })
        assert.strict.match(r.e, /^page\.screenshot\(\) failed \(Error\) in fun\(page\)\ncan not write error file \(Error E[A-Z]+\)\n$/) //R23
        assertNoSecret(r.e, ['MARK-ERR-1105', 'blocker'])
        assert.strict.equal(logs.length, 2)
        assertLog(logs[0], 'page.screenshot()')
        assert.strict.equal(logs[1].label, 'w-html2png: write error file failed')
        assert.strict.equal(logs[1].safe.step, 'write error file')
        assert.strict.match(logs[1].detail.message, /^E[A-Z]+: .*, mkdir /) //原錯誤交funLog(其引號內之路徑經wsemi遮罩)
    })

    it('未給funLog而寫錯誤檔失敗 -> 診斷寫於console.warn', async function() {
        //spec: 規則R23: 未給opt.funLog時每個失敗之步驟皆以console.warn輸出
        env.cfg.fail = { screenshot: true }
        let { cons } = await run({ mode: 'single', writeError: true, fdErr: path.join(fdTest, 'blocker', 'x'), funLog: undefined })
        assert.strict.deepStrictEqual(cons.filter((v) => v[1] === 'w-html2png: write error file failed').map((v) => v[0]), ['warn'])
    })

    it('逾時之訊息寫錯誤檔失敗 -> 附記為固定訊息(錯誤類型 代碼), 不含路徑', async function() {
        env.cfg.newPage = 'hang'
        let fdErr = path.join(fdTest, 'blocker', 'MARK-TERR-1105')
        let { r, logs } = await run({ mode: 'single', writeError: true, fdErr, timeout: 500 })
        assert.strict.match(r.e, /^timeout\[500ms\] in context\.newPage\(\)( \([a-z ,-]+\))?\ncan not write error file \(Error E[A-Z]+\)$/) //R23
        assertNoSecret(r.e, ['MARK-TERR-1105', 'blocker'])
        let lg = logs.filter((v) => v.label === 'w-html2png: write error file failed')
        assert.strict.equal(lg.length, 1)
        assert.strict.match(lg[0].detail.message, /^E[A-Z]+: .*, mkdir /) //原錯誤交funLog
    })

    it('刪除html暫存檔失敗 -> 錯誤檔內容為固定訊息(錯誤類型 代碼), 不含原錯誤; 原錯誤交funLog; 出圖不受影響', async function() {
        fs.unlinkSync = (fp, ...args) => {
            if (String(fp).includes('whweb_')) {
                let e = new Error(`EPERM: operation not permitted, unlink '${fp}' MARK-DEL-1105`)
                e.code = 'EPERM'
                throw e
            }
            return keepUnlink(fp, ...args)
        }
        let { r, logs } = await run({ mode: 'single', writeError: true, funGetUrl: () => 'http://127.0.0.1:9/x' })
        fs.unlinkSync = keepUnlink
        assert.strict.equal(r.ok, true, r.e) //刪除失敗不影響出圖
        let fns = fs.readdirSync(fdTest).filter((v) => /^err_.*_fpHtml\.json$/.test(v))
        assert.strict.equal(fns.length, 1)
        let c = fs.readFileSync(path.join(fdTest, fns[0]), 'utf8')
        assert.strict.match(c, /^can not delete html\[whweb_[0-9A-Za-z-]+\.html\] \(Error EPERM\)$/) //R23: 固定訊息(錯誤類型 代碼)
        let id = c.match(/whweb_([0-9A-Za-z-]+)\.html/)[1]
        assert.strict.equal(fns[0], `err_${id}_fpHtml.json`) //錯誤檔以該次之id命名, 與訊息內之暫存檔名同一id(h2p1105 mutcheck M085補案)
        assert.strict.equal(c.includes('MARK-DEL-1105'), false)
        assert.strict.equal(logs.length, 1)
        assert.strict.equal(logs[0].label, 'w-html2png: delete html file failed')
        assert.strict.deepStrictEqual(logs[0].safe, { step: 'delete html file', errType: 'Error', errCode: 'EPERM' })
        assert.strict.equal(logs[0].detail.message.includes('MARK-DEL-1105'), true) //原錯誤交funLog(記號不在引號內, 不被遮罩)
    })

    it('funGetUrl拋錯 -> reject保留使用端之訊息(D2)而遮罩網址帳密(D3)', async function() {
        let funGetUrl = () => {
            throw new Error('fgu-reason-1105 http://fu:fgu-pw-1105@127.0.0.1:9/x')
        }
        let { r } = await run({ mode: 'single', funGetUrl })
        assert.strict.equal(r.ok, false)
        assert.strict.equal(r.e.includes('fgu-reason-1105'), true, r.e) //D2: 使用端之回調保留其訊息
        assert.strict.equal(r.e.includes('fgu-pw-1105'), false, r.e) //D3: 遮罩網址帳密
        assert.strict.equal(r.e.endsWith(' in funGetUrl(fpHtml)\n'), true, r.e)
    })

    it('funGetUrl拋出不是Error之值 -> reject帶其內容(物件為JSON)而遮罩憑證, 沒有內容者為unknown error', async function() {
        for (let [v, msg] of [
            [{ reason: 'fgu-reason-2142', password: 'fgu-pw-2142' }, null],
            ['fgu-text-2142', 'fgu-text-2142 in funGetUrl(fpHtml)\n'],
            [null, 'unknown error in funGetUrl(fpHtml)\n'],
            [undefined, 'unknown error in funGetUrl(fpHtml)\n'],
        ]) {
            let funGetUrl = () => {
                throw v
            }
            let { r } = await run({ mode: 'single', funGetUrl })
            if (msg !== null) {
                assert.strict.equal(r.e, msg)
                continue
            }
            assert.ok(r.e.includes('fgu-reason-2142') && r.e.endsWith(' in funGetUrl(fpHtml)\n'), r.e)
            assert.strict.equal(r.e.includes('fgu-pw-2142'), false, r.e) //D3: 鍵名為憑證者遮罩
        }
    })

    it('rejectOnPageError之頁面錯誤 -> reject保留頁面錯誤訊息(R7)而遮罩網址帳密(D3)', async function() {
        env.cfg.nav = 'gate'
        let tr = makeTracer()
        let pm = run({ mode: 'single', rejectOnPageError: true, onTrace: tr.onTrace })
        await tr.wait('step', (e) => e.step === 'page.setContent()')
        let b = await env.waitLaunch(1)
        let pg = b.pages[0]
        await pg.waitOrder('setContent')
        pg.emit('pageerror', new Error('pe-reason-1105 http://fu:pe-pw-1105@127.0.0.1:9/x'))
        pg.gateNav.resolve()
        let { r } = await pm
        assert.strict.equal(r.ok, false)
        assert.strict.equal(r.e.startsWith('page error: pe-reason-1105'), true, r.e) //R7: 頁面錯誤保留其訊息
        assert.strict.equal(r.e.includes('pe-pw-1105'), false, r.e) //D3: 遮罩網址帳密
        assert.strict.equal(r.e.endsWith(' in fun(page)\n'), true, r.e)
    })

})
