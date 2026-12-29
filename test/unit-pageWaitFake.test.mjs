import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { mock } from 'node:test'
import WHtml2png from '../src/WHtml2png.mjs'
import { installFake, makeTracer, FAKE_DESTROYED } from './tools/fakeChromium.mjs'


//規則R18第4點: funPageWait以其值為真才算完成, 非同步函數以解析後之值判定(playwright之waitForFunction對回傳Promise者只等其落定); 為假者每200毫秒再執行, 上限60秒
//以假頁面給定每次之值, 以假時鐘(node:test mock.timers)推進; 真瀏覽器之效果見unit-pageWait
let fdTest = path.resolve('./test/_tmp/pageWaitFake')
let html = '<div>x</div>'
let exe = process.execPath //executablePath只需為存在之檔案(BrowserType已取代, 不會執行)
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }))
let flush = async () => {
    for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setImmediate(resolve))
    }
}


describe('unit-pageWaitFake', function() {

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
        mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1e12 })
        env = installFake({ pid: null })
    })

    afterEach(async function() {
        await env.releaseAll()
        await WHtml2png.close()
        env.restore()
        mock.timers.reset()
    })

    let funPageWait = async () => window.__done //只作為引數交給假頁面, 不執行
    let start = async (value) => {
        env.cfg.pageWaitValue = value
        let logs = []
        let tr = makeTracer()
        let pm = settle(WHtml2png(100, 50, 1, html, { mode: 'single', executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest, funPageWait, onTrace: tr.onTrace, funLog: (label, safe, detail) => logs.push({ label, detail }) }))
        await tr.wait('step', (e) => e.step === 'funPageWait')
        let page = env.launches[0].pages[0]
        await page.waitOrder('waitForFunction')
        await flush()
        return { pm, page, logs }
    }

    it('第一次之值即為真: 只執行一次, 引數為原函數、200毫秒輪詢、上限60秒', async function() {
        let { pm, page } = await start(() => true)
        let r = await pm
        assert.equal(r.ok, true, r.e)
        assert.equal(page.waitArgs.length, 1)
        assert.equal(page.waitArgs[0].fn, funPageWait)
        assert.equal(page.waitArgs[0].arg, null) //使用端之函數所收之引數同原本, 為null
        assert.deepEqual(page.waitArgs[0].opt, { polling: 200, timeout: 60000 })
    })

    for (let [name, v] of [['false', false], ['undefined(沒有回傳值)', undefined], ['0', 0], ['null', null]]) {
        it(`落定後之值為${name}: 不視為完成, 每200毫秒再執行, 為真才截圖`, async function() {
            let { pm, page } = await start((n) => n >= 3 ? 'done' : v)
            assert.equal(page.waitArgs.length, 1)
            assert.equal(page.order.includes('screenshot'), false)
            mock.timers.tick(199)
            await flush()
            assert.equal(page.waitArgs.length, 1) //未滿200毫秒不再執行
            mock.timers.tick(1)
            await flush()
            assert.equal(page.waitArgs.length, 2)
            assert.equal(page.order.includes('screenshot'), false)
            mock.timers.tick(200)
            let r = await pm
            assert.equal(r.ok, true, r.e)
            assert.deepEqual(page.waitArgs.map((a) => a.opt), [60000, 59800, 59600].map((timeout) => ({ polling: 200, timeout }))) //上限60秒為整段合計
        })
    }

    it('恆不為真: 滿60秒以失敗結束, 不截圖', async function() {
        let { pm, page, logs } = await start(() => false)
        let done = false
        pm.then(() => {
            done = true
        })
        for (let t = 0; t < 59800; t += 200) {
            mock.timers.tick(200)
            await flush()
        }
        assert.equal(done, false) //未滿60秒仍在等待
        mock.timers.tick(200)
        assert.deepEqual(await pm, { ok: false, e: 'funPageWait failed (Error) in fun(page)\n' })
        assert.equal(page.order.includes('screenshot'), false)
        assert.deepEqual(logs.map((v) => [v.label, v.detail.message]), [['w-html2png: funPageWait failed', 'funPageWait is not completed in 60000ms']])
    })

    it('判定時頁面已導覽(執行環境銷毀): 於新文件重新等待', async function() {
        let { pm, page } = await start((n) => n === 1 ? FAKE_DESTROYED : true)
        assert.equal(page.order.includes('screenshot'), false)
        mock.timers.tick(200)
        let r = await pm
        assert.equal(r.ok, true, r.e)
        assert.equal(page.waitArgs.length, 2)
    })

    it('判定卡住(頁面主執行緒不回應): 滿60秒以失敗結束, 不懸置', async function() {
        let { pm } = await start(() => new Promise(() => {}))
        let done = false
        pm.then(() => {
            done = true
        })
        mock.timers.tick(59999)
        await flush()
        assert.equal(done, false)
        mock.timers.tick(1)
        await flush()
        mock.timers.tick(200)
        assert.deepEqual(await pm, { ok: false, e: 'funPageWait failed (Error) in fun(page)\n' })
    })

    it('未滿60秒(只剩1毫秒)者仍再執行一次, 為真即完成', async function() {
        env.cfg.pageWait = 'gate'
        let { pm, page } = await start((n) => n >= 2)
        mock.timers.tick(59799)
        page.gateWait.resolve() //第59.799秒落定而值為假, 200毫秒後再執行
        await flush()
        mock.timers.tick(200)
        let r = await pm
        assert.equal(r.ok, true, r.e)
        assert.deepEqual(page.waitArgs.map((a) => a.opt.timeout), [60000, 1])
    })

    it('接近上限才得到值者, 仍至少留5秒供判定', async function() {
        env.cfg.pageWait = 'gate'
        let open = null
        let { pm, page } = await start(() => new Promise((resolve) => {
            open = resolve
        }))
        mock.timers.tick(59900)
        page.gateWait.resolve() //第59.9秒完成
        await flush()
        mock.timers.tick(4900)
        open(true)
        let r = await pm
        assert.equal(r.ok, true, r.e)
    })

})
