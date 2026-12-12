import assert from 'assert'
import { settledRun, isLoadedAll } from './tools/settledRun.mjs'


//測試輔助settledRun之前提(h2p1105, 裁示8a): 以合成之onTrace事件序列驗「每次嘗試皆已load」之判定, 涵蓋呼叫之所有結束方式(成功、拒絕、於載入步驟即結束、逾時)與每一次嘗試(有重試、多個呼叫共用onTrace)
//對照: 修前之前提(至少一個page-settled且皆非no-load)於「第1次嘗試於載入步驟即結束、第2次成立」與「兩呼叫之一未到page-settled」兩序列誤判成立
let att = (n) => ({ type: 'attempt', attempt: n })
let ps = (n, result) => ({ type: 'page-settled', attempt: n, result })
let step = (n, s) => ({ type: 'step', attempt: n, step: s })
let to = (n, s) => ({ type: 'timeout', attempt: n, step: s })
let rs = (events) => events.filter((e) => e.type === 'page-settled').map((e) => e.result)
let oldPre = (results) => results.length > 0 && results.every((r) => r !== 'no-load')

let cases = [
    { name: '單次嘗試已靜止', events: [att(1), step(1, 'waitPageSettled'), ps(1, 'settled')], exp: true },
    { name: '單次嘗試限時內未load', events: [att(1), ps(1, 'no-load')], exp: false },
    { name: '單次嘗試於載入步驟即拋錯(無page-settled)', events: [att(1), step(1, 'page.setContent()')], exp: false },
    { name: '單次嘗試逾時當下尚在載入步驟', events: [att(1), step(1, 'page.setContent()'), to(1, 'page.setContent()')], exp: false },
    { name: '逾時當下已過載入(funPageWait)', events: [att(1), ps(1, 'settled'), step(1, 'funPageWait'), to(1, 'funPageWait')], exp: true },
    { name: '頁內等待其他未達成之結果(busy、no-timer、error)不列入前提', events: [att(1), ps(1, 'busy'), att(2), ps(2, 'no-timer'), att(3), ps(3, 'error')], exp: true },
    { name: '重試: 兩次皆已靜止', events: [att(1), ps(1, 'settled'), att(2), ps(2, 'settled')], exp: true },
    { name: '重試: 第1次於載入步驟即結束、第2次已靜止', events: [att(1), step(1, 'page.setContent()'), att(2), ps(2, 'settled')], exp: false, oldExp: true },
    { name: '重試: 第1次no-load(給了rejectOnPageError視為失敗)、第2次已靜止', events: [att(1), ps(1, 'no-load'), att(2), ps(2, 'settled')], exp: false },
    { name: '兩呼叫共用onTrace: 皆已靜止', events: [att(1), att(1), ps(1, 'settled'), ps(1, 'settled')], exp: true },
    { name: '兩呼叫共用onTrace: 其一未到page-settled', events: [att(1), att(1), ps(1, 'settled')], exp: false, oldExp: true },
    { name: '無嘗試(未進入出圖流程)', events: [], exp: false },
]


describe('unit-settledRun', function() {

    for (let c of cases) {
        it(`前提: ${c.name} -> ${c.exp}`, function() {
            assert.strict.equal(isLoadedAll(rs(c.events), c.events), c.exp)
            if (c.oldExp !== undefined) {
                assert.strict.equal(oldPre(rs(c.events)), c.oldExp) //鑑別力: 修前之前提於此序列判定不同
            }
        })
    }

    let feed = (events) => (onTrace) => {
        for (let e of events) {
            onTrace(e)
        }
    }

    it('前提不成立之那次不計(含拋錯者), 改做下一次; 成立之那次交回其值', async function() {
        let seqs = [
            { events: [att(1), step(1, 'page.setContent()')], throws: 'env-slow' },
            { events: [att(1), ps(1, 'no-load')], value: 'skip' },
            { events: [att(1), ps(1, 'settled')], value: 'ok' },
        ]
        let i = 0
        let r = await settledRun(async (onTrace) => {
            let s = seqs[i++]
            feed(s.events)(onTrace)
            if (s.throws) {
                throw new Error(s.throws)
            }
            return s.value
        })
        assert.strict.equal(i, 3)
        assert.strict.equal(r.v, 'ok')
        assert.strict.deepStrictEqual(r.results, ['settled'])
    })

    it('前提成立而拋錯: 照常向上拋(受測性質之失敗, 不重做)', async function() {
        let n = 0
        let err = await settledRun(async (onTrace) => {
            n++
            feed([att(1), ps(1, 'settled')])(onTrace)
            throw new Error('product-failure')
        }).then(() => null, (e) => e)
        assert.strict.equal(n, 1)
        assert.strict.equal(String(err), 'Error: product-failure')
    })

    it('全數不成立: 以前提不成立之訊息失敗(列各次之結果與嘗試數)', async function() {
        let err = await settledRun(async (onTrace) => {
            feed([att(1), ps(1, 'no-load')])(onTrace)
        }, { tries: 2 }).then(() => null, (e) => e)
        assert.strict.equal(err instanceof assert.AssertionError, true)
        assert.strict.equal(err.message.includes('前提不成立: 2次'), true, err.message)
        assert.strict.equal(err.message.includes('no-load/1次嘗試 | no-load/1次嘗試'), true, err.message)
    })

})
