import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { makeFakeBundle, makeFakePkg, putMirrorParts } from './tools/fakeBundle.mjs'
import runChild from './tools/child.mjs'


//規則R24(dspec〈輸入參數之檢測機制〉V25): 收路徑之選項於呼叫當時轉為絕對路徑, 呼叫端其後切換工作目錄不影響該次呼叫
//以子行程於甲夾呼叫後立即切換至放有同名項目之乙夾, 斷言結果在甲夾而乙夾不變; 測試行程本身不切換工作目錄
let fdTest = path.resolve('./test/_tmp/cwdSwitch')
let fpChild = path.resolve('./test/tools/childCwd.mjs')
let pngFake = Buffer.from('fake-png').toString('base64')


//snap, 資料夾內全部檔案之相對路徑與內容
let snap = (fd) => {
    let r = {}
    for (let d of fs.readdirSync(fd, { recursive: true, withFileTypes: true })) {
        let fp = path.join(d.parentPath, d.name)
        r[path.relative(fd, fp).replace(/\\/g, '/')] = d.isDirectory() ? null : fs.readFileSync(fp, 'utf8')
    }
    return r
}


describe('unit-cwdSwitch', function() {

    this.timeout(60000)

    let fdA = ''
    let fdB = ''

    beforeEach(function() {
        fs.rmSync(fdTest, { recursive: true, force: true })
        fdA = path.join(fdTest, 'a')
        fdB = path.join(fdTest, 'b')
        for (let fd of [fdA, fdB]) {
            for (let sub of ['html', 'err', '_convertTemp']) {
                fs.mkdirSync(path.join(fd, sub), { recursive: true })
                fs.writeFileSync(path.join(fd, sub, 'keep.txt'), `${path.basename(fd)}-${sub}`)
            }
            fs.writeFileSync(path.join(fd, 'my-chrome.exe'), 'not a browser')
        }
    })

    after(function() {
        fs.rmSync(fdTest, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    let draw = async (opt) => {
        let before = snap(fdB)
        let c = await runChild(fpChild, { cwd: fdA, env: { CWD_CFG: JSON.stringify({ kind: 'draw', fdB, opt }) } })
        assert.equal(c.code, 0, c.out)
        assert.equal(c.result.cwd, fdB) //前提: 確已切換
        assert.equal(c.result.b64, pngFake)
        assert.deepEqual(snap(fdB), before)
        return c.result
    }

    //errNames, 資料夾內第一次嘗試之錯誤檔
    let errNames = (fd) => fs.readdirSync(fd).filter((v) => /^err_.*-1_all\.json$/.test(v))

    //spec: V25 切換後之第二次嘗試, 其html暫存檔、錯誤檔與執行檔路徑仍取自呼叫當時之工作目錄; 出圖後不留html暫存檔
    let cases = [
        ['相對路徑', { fdHtml: './html', fdErr: 'err', executablePath: './my-chrome.exe' }, 'html', 'err'],
        ['未給fdHtml、fdErr(預設./_convertTemp)', { executablePath: 'my-chrome.exe' }, '_convertTemp', '_convertTemp'],
    ]
    for (let mode of ['single', 'alive']) {
        for (let [name, opt, subHtml, subErr] of cases) {
            it(`${mode}: ${name}: 切換工作目錄後, 皆在呼叫當時之資料夾, 他處之同名項目不變`, async function() {
                let r = await draw({ mode, ...opt })
                assert.deepEqual(r.htmls.map(([fp, ok]) => [path.dirname(fp), ok]), [[path.join(fdA, subHtml), true], [path.join(fdA, subHtml), true]])
                assert.equal(errNames(path.join(fdA, subErr)).length, 1)
                assert.deepEqual(fs.readdirSync(path.join(fdA, subHtml)).filter((v) => v.endsWith('.html')), [])
                assert.deepEqual([...new Set(r.exes)], [path.join(fdA, 'my-chrome.exe')])
            })
        }
    }

    //spec: 給絕對路徑者不受影響
    it('絕對路徑: 用所給之資料夾與執行檔', async function() {
        let fdC = path.join(fdTest, 'c')
        let r = await draw({ fdHtml: path.join(fdC, 'html'), fdErr: path.join(fdC, 'err'), executablePath: process.execPath })
        assert.deepEqual(r.htmls.map(([fp, ok]) => [path.dirname(fp), ok]), [[path.join(fdC, 'html'), true], [path.join(fdC, 'html'), true]])
        assert.equal(errNames(path.join(fdC, 'err')).length, 1)
        assert.deepEqual(r.exes, [process.execPath, process.execPath])
    })

    //spec: ensureBins之opt.cacheDir、opt.mirror原樣交wsemi之fsEnsureBins, 由其於呼叫當時定案
    it('ensureBins: 相對之cacheDir與mirror取自呼叫當時之工作目錄', async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let fb = makeFakeBundle(fdTest)
        let mod = makeFakePkg(path.join(fdTest, 'pkg'), fb.manifest)
        putMirrorParts(path.join(fdA, 'mirror'), fb.parts)
        let before = snap(fdB)
        let c = await runChild(fpChild, { cwd: fdA, env: { W_BIN_CACHE: '', W_BIN_MIRROR: '', W_BIN_OFFLINE: '', CWD_CFG: JSON.stringify({ kind: 'bins', fdB, mod, opt: { cacheDir: './cache', mirror: './mirror', offline: true } }) } })
        assert.equal(c.code, 0, c.out)
        assert.equal(c.result.chrome, path.join(fdA, 'cache', fb.bundleId))
        assert.equal(fs.existsSync(path.join(fdA, 'cache', fb.bundleId, ...fb.relExe.split('/'))), true)
        assert.deepEqual(snap(fdB), before)
    })

})
