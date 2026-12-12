import assert from 'assert'


//settledRun, 以真chrome驗頁內腳本之效果(頁面錯誤、繪製)之測試用: 前提以事件判定, 不以時長推論
//規則R18第3項: 頁面於等待上限(timeSettleMax, 60秒)內未load時, 產品不視為失敗而續往下(維持出圖), 此時頁尾腳本(execJsPost等)可能尚未執行, 其頁面錯誤與繪製不在保證內;
//負載下載入可逾60秒(負載試驗曾見), 屬環境過慢而非受測性質, 故以page-settled事件驗前提, 前提不成立才再做一次; 前提成立之那次即交呼叫端斷言(受測性質本身不重跑); 全數不成立即令測試失敗
//fn(onTrace)回傳Promise; pre(results, events)為前提, 預設每次嘗試皆已load: 每個attempt事件皆有其page-settled事件(以個數對應, 同一onTrace可交給多個呼叫), 且每個page-settled結果皆非'no-load':
//依R18第1點, load送達時同步腳本(execJsPost等)已執行、其前之頁面錯誤必已收到, 故斷言同步頁尾腳本之效果只需此前提; 頁內等待之其他結果(busy、no-timer、error)不列入前提, 以免把產品之失敗當成環境而重做
//前提涵蓋呼叫之所有結束方式(h2p1105): 嘗試於page-settled之前即結束者(載入步驟拋錯、逾時當下尚在載入步驟、給了rejectOnPageError而no-load依R18第3點視為失敗)皆無其page-settled而不成立; 有重試者每一次嘗試皆須成立, 不只最後一次
//fn拋錯時: 該次前提成立即照常向上拋(受測性質之失敗); 前提不成立則該次不計(未load之頁面於負載下截圖亦可逾產品之60秒上限而失敗, 與受測性質無關), 改做下一次
let isLoadedAll = (rs, events) => {
    let nAttempt = events.filter((e) => e.type === 'attempt').length
    return nAttempt > 0 && rs.length === nAttempt && rs.every((r) => r !== 'no-load')
}
async function settledRun(fn, { tries = 3, pre = null } = {}) {
    let isPre = pre || isLoadedAll
    let notes = []
    for (let i = 0; i < tries; i++) {
        let events = []
        let v = null
        let err = null
        let thrown = false
        try {
            v = await fn((e) => {
                events.push(e)
            })
        }
        catch (e) {
            err = e
            thrown = true
        }
        let results = events.filter((e) => e.type === 'page-settled').map((e) => e.result)
        if (isPre(results, events)) {
            if (thrown) {
                throw err
            }
            return { v, events, results }
        }
        notes.push((results.join(',') || 'none') + `/${events.filter((e) => e.type === 'attempt').length}次嘗試` + (thrown ? `(拋錯: ${String(err).split('\n')[0]})` : ''))
    }
    assert.fail(`前提不成立: ${tries}次皆未於產品之等待上限內完成頁面載入(page-settled: ${notes.join(' | ')}; 環境過慢, 非受測性質)`)
}


export { settledRun, isLoadedAll }
