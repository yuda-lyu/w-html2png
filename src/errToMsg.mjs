import { stripVTControlCharacters } from 'util'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'


//errToMsg, 將任意錯誤轉為訊息字串: 取值依wsemi之getErrorMessage(Error或帶message之物件取message, 一般物件為JSON), 去除終端控制碼(playwright呼叫紀錄含色碼), 沒有內容者為'unknown error'; 本函數對任何輸入皆不拋錯
function errToMsg(err) {
    return stripVTControlCharacters(getErrorMessage(err)) || 'unknown error'
}


export default errToMsg
