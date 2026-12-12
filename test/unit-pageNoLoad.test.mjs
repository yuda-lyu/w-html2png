import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import WHtml2png from '../src/WHtml2png.mjs'
import { installFake, makeTracer } from './tools/fakeChromium.mjs'


//規則R18第3點(h2p1105, 裁示6b): 給了opt.rejectOnPageError為true者, 載入後之等待結果為'no-load'(限時內未load或頁面已關閉)即視為該次失敗: 固定訊息'waitPageSettled failed (no-load)', 依retry重試, 最終reject;
//未給或為false者維持原行為(續往下出圖); 其他未達成之結果(busy、no-timer、error)不論是否給了rejectOnPageError皆續往下
//以假playwright瀏覽器之cfg.load='reject'使waitForLoadState以錯誤結束(代表限時內未load), 結果以onTrace之page-settled事件確認(前提)
let fdTest = path.resolve('./test/_tmp/pageNoLoad')
let html = '<div>x</div>'
let exe = process.execPath //executablePath只需為存在之檔案(BrowserType已以setBrowserTypeForTest取代, 不會執行)
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))
let call = (opt) => WHtml2png(100, 50, 1, html, { executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest, ...opt })


describe('unit-pageNoLoad', function() {

    this.timeout(60000)

    let env = null

    after(function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    beforeEach(function() {
        fs.mkdirSync(fdTest, { recursive: true })
        env = installFake({ load: 'reject' })
    })

    afterEach(async function() {
        await env.releaseAll()
        await WHtml2png.close()
        env.restore()
    })

    let results = (tr) => tr.of('page-settled').map((e) => e.result)

    for (let mode of ['single', 'alive']) {

        it(`${mode}: rejectOnPageError=true且no-load -> reject固定訊息, 不截圖`, async function() {
            let tr = makeTracer()
            let r = await settle(call({ mode, rejectOnPageError: true, onTrace: tr.onTrace }))
            assert.strict.deepStrictEqual(results(tr), ['no-load']) //前提: 等待結果為no-load
            assert.strict.equal(r.ok, false)
            assert.strict.equal(r.e, 'waitPageSettled failed (no-load) in fun(page)\n') //R18第3點: 視為失敗, 固定訊息
            assert.strict.equal(env.launches[0].calls.screenshot, 0)
        })

        it(`${mode}: rejectOnPageError=true且no-load, retry=2 -> 重試一次後reject`, async function() {
            this.timeout(120000) //重試前等待5秒
            let tr = makeTracer()
            let r = await settle(call({ mode, rejectOnPageError: true, retry: 2, onTrace: tr.onTrace }))
            assert.strict.deepStrictEqual(results(tr), ['no-load', 'no-load'])
            assert.strict.equal(tr.of('attempt').length, 2) //R18第3點: 依retry重試
            assert.strict.equal(tr.of('retry').length, 1)
            assert.strict.equal(r.e, 'waitPageSettled failed (no-load) in fun(page)\n')
        })

        for (let v of [undefined, false]) {
            it(`${mode}: rejectOnPageError=${v}且no-load -> 維持出圖(R18第3點原行為)`, async function() {
                let tr = makeTracer()
                let r = await settle(call({ mode, rejectOnPageError: v, onTrace: tr.onTrace }))
                assert.strict.deepStrictEqual(results(tr), ['no-load']) //前提
                assert.strict.equal(r.ok, true, r.e)
                assert.strict.equal(env.launches[0].calls.screenshot, 1)
            })
        }

        it(`${mode}: rejectOnPageError=true而結果為error(非no-load) -> 仍續往下出圖`, async function() {
            env.cfg.load = 'ok'
            env.cfg.settle = 'reject'
            let tr = makeTracer()
            let r = await settle(call({ mode, rejectOnPageError: true, onTrace: tr.onTrace }))
            assert.strict.deepStrictEqual(results(tr), ['error']) //前提: 頁內等待反覆失敗
            assert.strict.equal(r.ok, true, r.e) //R18第3點: 只有no-load視為失敗
        })

        it(`${mode}: rejectOnPageError=true, no-load且已收到頁面錯誤 -> 兩者皆回報`, async function() {
            env.cfg.nav = 'gate'
            let tr = makeTracer()
            let pm = settle(call({ mode, rejectOnPageError: true, onTrace: tr.onTrace }))
            await tr.wait('step', (e) => e.step === 'page.setContent()')
            let pg = env.launches[0].pages[0]
            await pg.waitOrder('setContent')
            pg.emit('pageerror', new Error('boom-noload-1105'))
            pg.gateNav.resolve()
            let r = await pm
            assert.strict.deepStrictEqual(results(tr), ['no-load'])
            assert.strict.equal(r.e, 'waitPageSettled failed (no-load) in fun(page)\npage error: boom-noload-1105 in pageerror\n')
        })

    }

})
