import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import WHtml2png from '../src/WHtml2png.mjs'
import { installFake, makeTracer } from './tools/fakeChromium.mjs'


//規則R25: alive模式之每個常駐context同時只供一個呼叫使用(每個視窗只有一個分頁), 使截圖期間沒有他頁之開啟、關閉或改大小; 同時之呼叫各用各的context而並行, 依序之呼叫重用同一context
//以假playwright瀏覽器記錄各context曾開與尚開之頁面; 同步一律以opt.onTrace事件或假頁面之閘門, 不以延時偵測; 真瀏覽器之效果見unit-tile
let fdTest = path.resolve('./test/_tmp/ctxExclusive')
let html = '<div>x</div>'
let exe = process.execPath //executablePath只需為存在之檔案(BrowserType已取代, 不會執行)
let CTX_MAX = 8 //README與JSDoc所載之上限
let call = (scale, opt = {}) => WHtml2png(100, 50, scale, html, { mode: 'alive', executablePath: exe, retry: 1, fdHtml: fdTest, fdErr: fdTest, funLog: () => {}, ...opt })
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))
let mkFn = (fake) => {
    let f = () => false
    f.fake = fake //假頁面依此決定頁內等待行為: gate待測試放行
    return f
}


describe('unit-ctxExclusive', function() {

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
        env = installFake({ pid: null })
    })

    afterEach(async function() {
        await env.releaseAll()
        await WHtml2png.close()
        env.restore()
    })

    //startHeld, 發起n個同時之呼叫, 等到全部皆已開頁並卡在頁內等待(代表n個呼叫確實同時進行, 未被改為依序)
    let startHeld = async (n, scale, opt = {}) => {
        let trs = []
        let pms = []
        for (let i = 0; i < n; i++) {
            let tr = makeTracer()
            trs.push(tr)
            pms.push(settle(call(scale, { funPageWait: mkFn('gate'), onTrace: tr.onTrace, ...opt })))
        }
        await Promise.all(trs.map((tr) => tr.wait('step', (e) => e.step === 'funPageWait')))
        return { trs, pms, b: env.launches[0] }
    }

    it('同一scale之3個呼叫同時進行: 各用各的context, 每個context只有一個分頁', async function() {
        let { pms, b } = await startHeld(3, 2)
        assert.equal(env.launches.length, 1) //R12: 仍共用一個常駐瀏覽器
        assert.equal(b.contexts.length, 3)
        assert.deepEqual(b.contexts.map((c) => c.pages().length), [1, 1, 1])
        assert.deepEqual(b.contexts.map((c) => c.opt.deviceScaleFactor), [2, 2, 2])
        for (let pg of b.pages) {
            pg.gateWait.resolve()
        }
        let rs = await Promise.all(pms)
        assert.deepEqual(rs.map((r) => r.ok), [true, true, true], JSON.stringify(rs))
        assert.deepEqual(b.contexts.map((c) => c.closed), [false, false, false]) //釋放後留供重用
    })

    it('釋放後之context供其後之呼叫重用: 依序之呼叫恆取最近用過者, 不新建', async function() {
        let { pms, b } = await startHeld(2, 2)
        b.pages[0].gateWait.resolve()
        await Promise.race(pms) //第一個結束, 第二個仍在進行

        //第一個之context已閒置: 重用之, 不取用使用中者
        let r3 = await settle(call(2))
        assert.equal(r3.ok, true, r3.e)
        assert.equal(b.contexts.length, 2)
        assert.deepEqual(b.contexts.map((c) => c.pgs.length), [2, 1])

        //第二個結束後兩者皆閒置: 取最近取用者(第一個), 連續數次皆同
        b.pages[1].gateWait.resolve()
        await Promise.all(pms)
        for (let i = 0; i < 3; i++) {
            let r = await settle(call(2))
            assert.equal(r.ok, true, r.e)
        }
        assert.equal(b.contexts.length, 2)
        assert.deepEqual(b.contexts.map((c) => c.pgs.length), [5, 1])
    })

    it('閒置之context只供同一scale使用', async function() {
        for (let s of [1, 2, 1, 2]) {
            let r = await settle(call(s))
            assert.equal(r.ok, true, r.e)
        }
        assert.deepEqual(env.launches[0].contexts.map((c) => [c.opt.deviceScaleFactor, c.pgs.length]), [[1, 2], [2, 2]])
    })

    it('出圖失敗(截圖失敗)者亦釋放其context供重用', async function() {
        env.cfg.screenshot = 'reject'
        let r1 = await settle(call(2))
        assert.equal(r1.e, 'page.screenshot() failed (Error) in fun(page)\n')
        let r2 = await settle(call(2))
        assert.equal(r2.ok, false)
        assert.deepEqual(env.launches[0].contexts.map((c) => [c.pgs.length, c.closed]), [[2, false]])
    })

    it('呼叫結束後仍有分頁之context(網頁自行開啟之視窗)不再重用: 關閉之, 下一個呼叫新建', async function() {
        env.cfg.popup = true
        let r1 = await settle(call(2))
        assert.equal(r1.ok, true, r1.e)
        let b = env.launches[0]
        assert.deepEqual(b.contexts.map((c) => c.closed), [true])
        b.cfg.popup = false
        let r2 = await settle(call(2))
        assert.equal(r2.ok, true, r2.e)
        assert.deepEqual(b.contexts.map((c) => c.closed), [true, false])
        assert.equal(env.launches.length, 1) //不影響常駐瀏覽器
    })

    it('無法判定是否仍有分頁(pages()拋錯)之context視為仍有而關閉', async function() {
        let { pms, b } = await startHeld(1, 2)
        b.contexts[0].pages = () => {
            throw new Error('fake pages failed')
        }
        b.pages[0].gateWait.resolve()
        let [r] = await Promise.all(pms)
        assert.equal(r.ok, true, r.e) //不影響本次之圖
        assert.equal(b.contexts[0].closed, true)
    })

    it('同時之呼叫超過上限8: 全部並行且成功, 結束後常駐之context不超過8', async function() {
        let n = CTX_MAX + 2
        let { trs, pms, b } = await startHeld(n, 2)
        assert.equal(b.contexts.length, n)
        assert.deepEqual(b.contexts.map((c) => c.pages().length), Array(n).fill(1))
        assert.deepEqual(trs.flatMap((tr) => tr.of('context-evict')).map((e) => [e.scale, e.busy]), [[2, true], [2, true]]) //R20: 最久未用者皆使用中, 待其呼叫結束才關閉
        assert.deepEqual(b.contexts.map((c) => c.closed), Array(n).fill(false))
        for (let pg of b.pages) {
            pg.gateWait.resolve()
        }
        let rs = await Promise.all(pms)
        assert.deepEqual(rs.map((r) => r.ok), Array(n).fill(true), JSON.stringify(rs))
        assert.deepEqual(b.contexts.map((c) => c.closed), [true, true, ...Array(CTX_MAX).fill(false)])
    })

    it('逾時之呼叫只釋放其context一次: 該次嘗試晚結束時, 不釋放已由他呼叫取用者', async function() {
        let tr1 = makeTracer()
        let r1 = await settle(call(2, { timeout: 300, funPageWait: mkFn('gate'), onTrace: tr1.onTrace }))
        assert.equal(r1.e, 'timeout[300ms] in funPageWait') //前提: 頁面層逾時, 其頁內等待尚未返回

        //第二個呼叫取用該context並進行中; 此時第一個之頁內等待才返回而收尾(再次釋放)
        let h2 = await startHeld(1, 2)
        let b = h2.b
        assert.equal(b.contexts.length, 1) //前提: 逾時者之context已釋放而重用
        b.pages[0].gateWait.resolve()
        await tr1.wait('step', (e) => e.step === 'release()')

        //第三個呼叫: 該context使用中, 須新建
        let h3 = await startHeld(1, 2)
        assert.equal(b.contexts.length, 2)
        assert.deepEqual(b.contexts.map((c) => c.pages().length), [1, 1])
        for (let pg of b.pages) {
            pg.gateWait.resolve()
        }
        let rs = await Promise.all([...h2.pms, ...h3.pms])
        assert.deepEqual(rs.map((r) => r.ok), [true, true], JSON.stringify(rs))
    })

})
