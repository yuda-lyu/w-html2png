import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import WHtml2png from '../src/WHtml2png.mjs'
import { decodePng } from './tools/png.mjs'
import { setBinEnv } from './tools/binEnv.mjs'
import { settledRun } from './tools/settledRun.mjs'


//規則R18第4點: opt.funPageWait給非同步函數者, 以解析後之值判定完成, 拋錯或拒絕為該次失敗; 以套件自帶之真chrome驗: 圖之底色由頁內變數決定, 未等到完成即截圖者為紅色
//頁面以funPageWait被呼叫之次數決定何時完成(不依時長), 故與機器快慢無關
let fdTest = path.resolve('./test/_tmp/pageWait')
let html = `<div id="box" style="position:absolute; left:0; top:0; width:100px; height:50px; background:rgb(255,0,0);"></div>`
let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }))
let colorAt = (b64, x, y) => {
    let img = decodePng(b64)
    return [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 3)]
}
let RED = [255, 0, 0]
let BLUE = [0, 0, 255]


describe('unit-pageWait', function() {

    this.timeout(300000) //只防懸置: 前提不成立時至多再做兩次

    let restoreBin = null

    before(async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        fs.rmSync(fdTest, { recursive: true, force: true })
        fs.mkdirSync(fdTest, { recursive: true })
        restoreBin = await setBinEnv('pageWaitMirror')
    })

    after(async function() {
        await WHtml2png.close()
        fs.rmSync(fdTest, { recursive: true, force: true })
        if (restoreBin) {
            restoreBin()
        }
    })

    let draw = async (funPageWait) => {
        let { v } = await settledRun((onTrace) => settle(WHtml2png(100, 50, 1, html, { mode: 'alive', retry: 1, funPageWait, onTrace, funLog: () => {} })))
        return v
    }

    it('同步函數: 第3次才回傳true並改為藍色, 圖為藍色', async function() {
        let r = await draw(() => {
            window.__n = (window.__n || 0) + 1
            if (window.__n < 3) {
                return false
            }
            document.querySelector('#box').style.background = 'rgb(0,0,255)'
            return true
        })
        assert.equal(r.ok, true, r.e)
        assert.deepEqual(colorAt(r.v, 50, 25), BLUE)
    })

    it('非同步函數: 解析為false者不算完成, 第3次才解析為true並改為藍色, 圖為藍色', async function() {
        let r = await draw(async () => {
            window.__n = (window.__n || 0) + 1
            await new Promise((resolve) => setTimeout(resolve, 10))
            if (window.__n < 3) {
                return false
            }
            document.querySelector('#box').style.background = 'rgb(0,0,255)'
            return true
        })
        assert.equal(r.ok, true, r.e)
        assert.deepEqual(colorAt(r.v, 50, 25), BLUE)
    })

    it('回傳Promise之一般函數: 等到其解析, 同樣以解析後之值判定', async function() {
        let r = await draw(() => {
            window.__n = (window.__n || 0) + 1
            return new Promise((resolve) => {
                setTimeout(() => {
                    if (window.__n === 2) {
                        document.querySelector('#box').style.background = 'rgb(0,0,255)'
                    }
                    resolve(window.__n === 2 ? document.body : null) //真值不限於true
                }, 10)
            })
        })
        assert.equal(r.ok, true, r.e)
        assert.deepEqual(colorAt(r.v, 50, 25), BLUE)
    })

    for (let [name, f] of [
        ['非同步函數拋錯', async () => {
            throw new Error('fail-on-purpose')
        }],
        ['回傳被拒絕之Promise', () => Promise.reject(new Error('fail-on-purpose'))],
        ['同步函數拋錯', () => {
            throw new Error('fail-on-purpose')
        }],
    ]) {
        it(`${name}: 視為該次失敗, 訊息為固定詞彙`, async function() {
            let r = await draw(f)
            assert.deepEqual(r, { ok: false, e: 'funPageWait failed (Error) in fun(page)\n' })
        })
    }

    it('對照: 未給funPageWait者即時截圖, 圖為紅色', async function() {
        let r = await draw(null)
        assert.equal(r.ok, true, r.e)
        assert.deepEqual(colorAt(r.v, 50, 25), RED)
    })

})
