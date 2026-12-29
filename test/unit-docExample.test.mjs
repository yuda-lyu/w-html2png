import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import runChild from './tools/child.mjs'


//規格(src/WHtml2png.mjs之JSDoc @example): 範例整段複製即可執行(含所需之匯入), 於工作目錄寫出test-scla.png
//以子行程於暫存資料夾執行範例原文; 套件w-html2png以該資料夾之node_modules內之替身供應(回傳固定之base64並記錄引數), 不啟動瀏覽器、不連網
let fdt = path.resolve('./test/_tmp/docExample')
let fdPkg = path.join(fdt, 'node_modules', 'w-html2png')


//getExample, 取JSDoc之@example內文(去除各列之' * '前綴)
let getExample = (fp) => {
    let src = fs.readFileSync(fp, 'utf8').replace(/\r\n/g, '\n') //取出之工作樹可為CRLF(core.autocrlf)
    let ms = [...src.matchAll(/^ \* @example\n([\s\S]*?)^ \*\/$/gm)]
    assert.strict.equal(ms.length, 1, `前提: ${fp}恰有一個@example`)
    return ms[0][1].split('\n').map((v) => v.replace(/^ \* ?/, '')).join('\n')
}


describe('unit-docExample', function() {

    this.timeout(60000)

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdPkg, { recursive: true })
        fs.writeFileSync(path.join(fdPkg, 'package.json'), JSON.stringify({ name: 'w-html2png', version: '0.0.0', type: 'module', main: 'index.js' }))
        fs.writeFileSync(path.join(fdPkg, 'index.js'), [
            `import fs from 'fs'`,
            `export default async (...args) => {`,
            `    fs.writeFileSync('./args.json', JSON.stringify(args))`,
            `    return Buffer.from('fake-png').toString('base64')`,
            `}`,
            ``,
        ].join('\n'))
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    it('WHtml2png之範例可直接執行並寫出圖檔', async function() {
        let fp = path.join(fdt, 'example.mjs')
        fs.writeFileSync(fp, getExample('src/WHtml2png.mjs'))
        let r = await runChild(fp, { cwd: fdt, timeoutMs: 30000 })
        assert.strict.equal(r.code, 0, r.out)
        assert.strict.equal(r.out.trim(), 'finish') //範例之失敗分支只印錯誤而離開碼仍為0, 故以完成訊息判定
        let [width, height, scale, html] = JSON.parse(fs.readFileSync(path.join(fdt, 'args.json'), 'utf8'))
        assert.strict.deepStrictEqual([width, height, scale], [620, 235, 3])
        assert.ok(html.includes('Panel Title'))
        assert.strict.equal(fs.readFileSync(path.join(fdt, 'test-scla.png'), 'utf8'), 'fake-png')
    })

})
