import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import getFdPkg from './pkgRoot.mjs'


//libs, 頁面模板引用之函式庫網址與本機檔案(相依lodash、wsemi); 自有套件wsemi之網址指其gh-pages(dspec〈自有套件之瀏覽器端取用與gh-pages〉規則2)
let libs = [
    { url: 'https://cdn.jsdelivr.net/npm/lodash/lodash.min.js', mod: 'lodash/lodash.min.js' },
    { url: 'https://yuda-lyu.github.io/wsemi/dist/wsemi.umd.js', mod: 'wsemi/dist/wsemi.umd.js' },
]


//bodies, 已讀得之本機檔案內容(網址 -> Buffer), 每行程各檔讀成一次即快取; 讀取失敗者不快取, 下一次再讀
let bodies = new Map()


//resolveLibFile, 解析本機檔案: 先自本套件根解析(本套件之相依, 含被打包進他套件之情形), 再自模組位置解析; 皆不可得回傳null
let resolveLibFile = (mod) => {
    let bases = []
    let fdPkg = getFdPkg()
    if (fdPkg) {
        bases.push(path.join(fdPkg, 'package.json'))
    }
    bases.push(import.meta.url)
    for (let b of bases) {
        try {
            return createRequire(b).resolve(mod)
        }
        catch (err) {}
    }
    return null
}


//getBody, 取得函式庫之本機檔案內容, 解析不到或讀取失敗即拋錯
let getBody = (lib) => {
    if (!bodies.has(lib.url)) {
        let fp = resolveLibFile(lib.mod)
        if (fp === null) {
            throw new Error(`can not resolve ${lib.mod}`)
        }
        bodies.set(lib.url, fs.readFileSync(fp))
    }
    return bodies.get(lib.url)
}


/**
 * 於context攔截模板之函式庫網址, 改由本機檔案供應(離線可用、版本固定為已安裝之相依); 本機檔案不可得者不攔截, 維持自CDN載入, 並逐一通知
 *
 * @param {Object} context 輸入playwright之BrowserContext
 * @param {Function} onFail 輸入本機檔案不可得時之通知函數, 格式為(mod, err)=>{}, mod為libs所列之模組檔名, err為原錯誤
 * @returns {Promise} 回傳Promise
 */
async function routeLibs(context, onFail) {
    for (let lib of libs) {
        let body = null
        try {
            body = getBody(lib)
        }
        catch (err) {
            onFail(lib.mod, err)
            continue
        }
        await context.route(lib.url, (route) => {
            return route.fulfill({
                status: 200,
                contentType: 'application/javascript; charset=utf-8',
                body,
            })
        })
    }
}


export { resolveLibFile }
export default routeLibs
