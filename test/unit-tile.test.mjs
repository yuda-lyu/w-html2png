import './tools/fetchBlock.mjs'
import assert from 'assert/strict'
import WHtml2png from '../src/WHtml2png.mjs'
import { setBinEnv, getChromeExe } from './tools/binEnv.mjs'
import { gridHtml, gridCheck, tileRepro } from './tools/tileRepro.mjs'


//規則R25: 同時出圖時各圖不受其他呼叫之頁面開關影響, 不得到重複拼貼之圖; 以套件自帶之真chrome驗
//測試頁為每格顏色相異之方格, 逐格驗中心顏色: 重複拼貼、錯位、縮放錯誤皆有錯格
//第1案以閘門使另一呼叫之關頁必落在截圖期間(重現方法見test/tools/tileRepro.mjs, 修前版20組皆得到壞圖), 不靠機率; 第2案不加閘門, 為一般之同時出圖
describe('unit-tile', function() {

    this.timeout(180000) //只防懸置: 平時各案約數秒

    let restoreBin = null

    before(async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        restoreBin = await setBinEnv('tileMirror')
    })

    after(async function() {
        await WHtml2png.close()
        if (restoreBin) {
            restoreBin()
        }
    })

    for (let [scale, pairs] of [[3, 3], [1, 1]]) {
        it(`倍率${scale}: 截圖期間另一呼叫關閉頁面 -> 兩張皆正確, 且兩呼叫不共用context`, async function() {
            let r = await tileRepro({ WHtml2png, executablePath: await getChromeExe(), pairs, scale })
            assert.deepEqual(r.images, Array.from({ length: pairs * 2 }, () => ({ size: `${900 * scale}x${700 * scale}`, wrong: 0, total: 252, period: null })))
            assert.equal(r.shared, 0)
            assert.equal(r.nContexts, 2, '其後各組重用前一組之context')
        })
    }

    it('6張同時(大小與倍率各異, 每張錯開40毫秒) -> 每張皆正確', async function() {
        let cs = [[900, 700, 3], [500, 400, 2], [900, 700, 3], [300, 200, 1], [600, 700, 3], [900, 300, 1.5]]
        let rs = await Promise.all(cs.map(async ([w, h, scale], i) => {
            await new Promise((resolve) => setTimeout(resolve, i * 40))
            let b64 = await WHtml2png(w, h, scale, gridHtml(w, h), { mode: 'alive', retry: 1 })
            return gridCheck(b64, w, h, scale)
        }))
        assert.deepEqual(rs, cs.map(([w, h, scale]) => ({ size: `${w * scale}x${h * scale}`, wrong: 0, total: w * h / 2500, period: null })))
    })

})
