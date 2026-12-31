import './tools/fetchBlock.mjs'
import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { pathToFileURL } from 'url'
import { makeFakeBundle, makeFakePkg, putMirrorParts } from './tools/fakeBundle.mjs'


//規格(src/WHtml2png.mjs之getBundledChrome與core): 未給executablePath時取套件自帶chrome;
//組chrome內portable/App/Chrome-bin/<版本>/chrome.exe須恰有一個, 否則reject帶E_MANIFEST之訊息;
//其餘取不到者之訊息為wsemi fsEnsureBins附於錯誤之rejectText: E_OFFLINE_MISSING者只含缺檔之組名與準備方法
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

    //錯誤沒有code者以E_ENSURE_BINS代之, 其後為原錯誤之訊息
    it('清單內沒有chrome組(所得之錯誤沒有錯誤碼) -> 訊息以[E_ENSURE_BINS]起首', async function() {
        let manifest = structuredClone(fb.manifest)
        manifest.bundles[0].name = 'other'
        let WHtml2png = await makeRoot('noChrome', manifest)
        let fdMirror = path.join(fdt, 'mirror-other')
        putMirrorParts(fdMirror, fb.parts)
        let r = await withEnv({ W_BIN_CACHE: path.join(fdt, 'cache-other'), W_BIN_MIRROR: fdMirror, W_BIN_OFFLINE: '1' }, () => settle(WHtml2png(100, 50, 1, '<div></div>', { retry: 1 })))
        assert.strict.equal(r.ok, false)
        assert.match(r.e, /^\[E_ENSURE_BINS\] \S/)
    })

    it('離線缺檔 -> 訊息列出缺檔之各組名', async function() {
        let manifest = structuredClone(fb.manifest)
        manifest.bundles.push({ ...structuredClone(manifest.bundles[0]), name: 'extra' })
        let WHtml2png = await makeRoot('twoBundles', manifest)
        let r = await withEnv({ W_BIN_CACHE: path.join(fdt, 'cache-empty'), W_BIN_MIRROR: '', W_BIN_OFFLINE: '1' }, () => settle(WHtml2png(100, 50, 1, '<div></div>', { retry: 1 })))
        assert.strict.equal(r.ok, false)
        assert.strict.equal(r.e, '[E_OFFLINE_MISSING] chrome, extra: missing from the cache and the mirror while offline; for offline preparation call ensureBins() and read err.missing[] (cachePath, mirrorPath) to get where to put it')
    })

    //下載失敗者wsemi之訊息為多行(原因、建議、附註), rejectText併為一行
    it('下載失敗 -> 訊息為一行, 含錯誤碼、組名、原因與建議, 不含網址', async function() {
        let WHtml2png = await makeRoot('http404', fb.manifest)
        let fetch0 = globalThis.fetch
        globalThis.fetch = async () => new Response('x', { status: 404 })
        try {
            let r = await withEnv({ W_BIN_CACHE: path.join(fdt, 'cache-404'), W_BIN_MIRROR: '', W_BIN_OFFLINE: '' }, () => settle(WHtml2png(100, 50, 1, '<div></div>', { retry: 1 })))
            assert.strict.equal(r.ok, false)
            assert.strict.equal(r.e, '[E_HTTP] fsEnsureBins[w-html2png] bundle[chrome] file[portable.zip.001] from github: failed to download (code E_HTTP, step request, attempt 1): HTTP 404 hint: the file does not exist at the url or access is denied, check the url note: the output file was not modified by this call')
        }
        finally {
            globalThis.fetch = fetch0
        }
    })

})
