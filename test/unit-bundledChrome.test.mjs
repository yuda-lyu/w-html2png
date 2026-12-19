import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { pathToFileURL } from 'url'
import { makeFakeBundle, makeFakePkg, putMirrorParts } from './tools/fakeBundle.mjs'


//規格(src/WHtml2png.mjs之getBundledChrome與core): 未給executablePath時取套件自帶chrome;
//組chrome內portable/App/Chrome-bin/<版本>/chrome.exe須恰有一個, 否則reject帶E_MANIFEST之訊息;
//E_OFFLINE_MISSING之訊息只含缺檔之組名與準備方法
//以假套件根(本套件src之副本＋假bin/manifest.json)與鏡像、離線驗之, 不連網、不啟動瀏覽器
let fdt = path.resolve('./test/_tmp/bundledChrome')


//makeRoot, 建假套件根(src整份副本與給定之清單), 回傳其WHtml2png
let makeRoot = async (name, manifest) => {
    let fdPkg = path.join(fdt, name)
    makeFakePkg(fdPkg, manifest)
    for (let f of fs.readdirSync('src')) {
        fs.copyFileSync(path.join('src', f), path.join(fdPkg, 'src', f))
    }
    return (await import(pathToFileURL(path.join(fdPkg, 'src', 'WHtml2png.mjs')).href)).default
}


//withEnv, 暫時設定環境變數
let withEnv = async (vars, fn) => {
    let old = {}
    for (let [k, v] of Object.entries(vars)) {
        old[k] = process.env[k]
        process.env[k] = v
    }
    try {
        return await fn()
    }
    finally {
        for (let [k, v] of Object.entries(old)) {
            if (v === undefined) {
                delete process.env[k]
            }
            else {
                process.env[k] = v
            }
        }
    }
}


let settle = (pm) => pm.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e) }))


describe('unit-bundledChrome', function() {

    this.timeout(60000)

    let fb = null

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdt, { recursive: true })
        fb = makeFakeBundle(fdt)
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    it('組內chrome.exe不是恰一個 -> reject E_MANIFEST', async function() {
        let manifest = structuredClone(fb.manifest)
        let x = manifest.bundles[0].archives[0].extract
        x.files = x.files.filter((f) => f.path !== fb.relExe)
        let WHtml2png = await makeRoot('noExe', manifest)
        let fdMirror = path.join(fdt, 'mirror')
        putMirrorParts(fdMirror, fb.parts)
        let r = await withEnv({ W_BIN_CACHE: path.join(fdt, 'cache'), W_BIN_MIRROR: fdMirror, W_BIN_OFFLINE: '1' }, () => settle(WHtml2png(100, 50, 1, '<div></div>', { retry: 1 })))
        assert.strict.equal(r.ok, false)
        assert.strict.equal(r.e, '[E_MANIFEST] the bundle chrome must have exactly one portable/App/Chrome-bin/<version>/chrome.exe, found 0')
    })

    it('離線缺檔 -> 訊息列出缺檔之各組名', async function() {
        let manifest = structuredClone(fb.manifest)
        manifest.bundles.push({ ...structuredClone(manifest.bundles[0]), name: 'extra' })
        let WHtml2png = await makeRoot('twoBundles', manifest)
        let r = await withEnv({ W_BIN_CACHE: path.join(fdt, 'cache-empty'), W_BIN_MIRROR: '', W_BIN_OFFLINE: '1' }, () => settle(WHtml2png(100, 50, 1, '<div></div>', { retry: 1 })))
        assert.strict.equal(r.ok, false)
        assert.strict.equal(r.e, '[E_OFFLINE_MISSING] offline: chrome, extra is not in the cache or the mirror; to get where to place it, call ensureBins() of this package and read the err.missing[] (cachePath, mirrorPath, bundle.files) of its E_OFFLINE_MISSING error')
    })

})
