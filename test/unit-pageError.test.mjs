import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { pathToFileURL } from 'url'
import WHtml2png from '../src/WHtml2png.mjs'
import { decodePng, countNonWhite } from './tools/png.mjs'
import { setBinEnv } from './tools/binEnv.mjs'
import { settledRun } from './tools/settledRun.mjs'


//規則R7: opt.rejectOnPageError=true時, 頁面端未捕捉之例外(同步、語法錯、非同步、未處理之rejection)使該次失敗並reject字串(含頁面錯誤); 預設false維持出圖


let html = '<div id="c" style="width:200px;height:100px;"></div>'
let draw = 'document.getElementById("c").style.background = "rgb(0,0,255)";'
let cases = [
    { id: 'sync throw', post: `throw new Error("boom1"); ${draw}`, msg: 'boom1' },
    { id: 'syntax error', post: `var a = ; ${draw}`, msg: 'Unexpected token' },
    { id: 'async throw', post: 'setTimeout(function () { throw new Error("late2") }, 50);', msg: 'late2' },
    { id: 'unhandled rejection', post: 'Promise.reject(new Error("rej3"));', msg: 'rej3' },
]


describe('unit-pageError', function() {

    let restoreBin = null

    before(async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        restoreBin = await setBinEnv('pageErrorMirror') //套件自帶之chrome由本機鏡像經ensureBins取得, 不連外網
    })

    after(async function() {
        await WHtml2png.close()
        if (restoreBin) {
            restoreBin()
        }
    })

    it('control: no page error renders with rejectOnPageError=true', async function() {
        let b64 = await WHtml2png(200, 100, 1, html, { mode: 'alive', retry: 1, rejectOnPageError: true, execJsPost: draw })
        assert.ok(countNonWhite(decodePng(b64)) > 10000)
    })

    it('page errors are retried according to retry', async function() {
        this.timeout(900000) //只防懸置: 前提(各次嘗試皆於等待上限內完成載入)不成立時至多再做兩次
        let fdHtml = path.resolve('./test/_tmp/pageError')
        fs.mkdirSync(fdHtml, { recursive: true })
        let v = null
        try {
            v = (await settledRun(async (onTrace) => {
                let n = 0
                let err = null
                await WHtml2png(100, 50, 1, html, {
                    retry: 2,
                    rejectOnPageError: true,
                    execJsPost: 'throw new Error("again")',
                    fdHtml,
                    onTrace,
                    funGetUrl: (fp) => {
                        n++
                        return pathToFileURL(fp).href
                    },
                }).catch((e) => {
                    err = e
                })
                return { n, err }
            })).v
        }
        finally {
            fs.rmSync(fdHtml, { recursive: true, force: true })
        }
        assert.strict.equal(v.n, 2)
        assert.ok(String(v.err).includes('again'))
    })

    for (let c of cases) {

        it(`${c.id}: rejectOnPageError=true rejects with page error message`, async function() {
            let err = null
            await WHtml2png(200, 100, 1, html, { mode: 'alive', retry: 1, rejectOnPageError: true, execJsPost: c.post })
                .catch((e) => {
                    err = e
                })
            assert.strict.equal(typeof err, 'string')
            assert.ok(err.includes('page error') && err.includes(c.msg), err)
        })

        it(`${c.id}: default keeps resolving (backward compatible)`, async function() {
            let b64 = await WHtml2png(200, 100, 1, html, { mode: 'alive', retry: 1, execJsPost: c.post })
            assert.ok(typeof b64 === 'string' && b64.length > 0)
        })

    }

})
