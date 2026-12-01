const { _electron: electron } = require(process.env.PLAYWRIGHT_LIB || 'playwright')
const assert = require('node:assert/strict')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')

async function verify() {
  const profile = await mkdtemp(path.join(tmpdir(), 'bestall-wechat-test-'))
  let app
  try {
    app = await electron.launch({ executablePath: process.env.ELECTRON_PATH, timeout: 15000, args: [path.join(__dirname, 'fixtures/wechat-window.mjs'), `--user-data-dir=${profile}`], env: { ...process.env, WECHAT_TEST_PROFILE: profile } })
    const page = await app.firstWindow({ timeout: 15000 }); page.setDefaultTimeout(6000)
    const button = name => page.getByRole('button', { name, exact: true })
    const activeCount = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length)
    async function activeName() {
      return app.evaluate(async ({ BrowserWindow }) => {
        const view = BrowserWindow.getAllWindows()[0].contentView.children[0]
        if (!view?.getVisible() || await view.webContents.getTitle() !== 'Offline login fixture') return null
        return view.webContents.executeJavaScript('localStorage.getItem("fixture") || "empty"')
      })
    }
    async function waitForName(name) {
      for (let attempt = 0; attempt < 100; attempt++) { if (await activeName() === name) return; await new Promise(resolve => setTimeout(resolve, 50)) }
      assert.equal(await activeName(), name)
    }
    async function add(name) {
      await button('添加账号').click(); await page.getByLabel('账号备注').fill(name); await button('打开扫码登录').click(); await waitForName('empty')
      await app.evaluate(async ({ BrowserWindow }, name) => {
        const contents = BrowserWindow.getAllWindows()[0].contentView.children[0].webContents
        if (await contents.executeJavaScript('typeof window.bestallWechat') !== 'undefined') throw new Error('Guest received host bridge')
        await contents.executeJavaScript(`localStorage.setItem('fixture', ${JSON.stringify(name)})`)
      }, name)
    }
    await button('消息').click(); await add('门店一'); await add('门店二')
    const accounts = await page.evaluate(async () => (await window.bestallWechat.list()).accounts)
    const pick = name => page.getByRole('button', { name: new RegExp(name) }).click()
    await pick('门店一'); await waitForName('门店一')
    await button('SEO').click(); assert.equal(await activeCount(), 0)
    await button('消息').click(); await pick('门店二'); await waitForName('门店二')
    await button('移除账号').click(); assert.equal(await activeCount(), 0); await button('取消').click(); await waitForName('门店二')
    await pick('门店一'); await button('移除账号').click(); await button('确认移除').click()
    await page.getByText('请选择一个微信账号', { exact: true }).waitFor(); await pick('门店二'); await waitForName('门店二')
    await app.evaluate(async ({ session, WebContentsView }, id) => {
      const check = new WebContentsView({ webPreferences: { session: session.fromPartition(`persist:bestall-wechat-${id}`), sandbox: true } })
      try { await check.webContents.loadURL('https://wx.qq.com/'); if (await check.webContents.executeJavaScript('localStorage.getItem("fixture")') !== null) throw new Error('Removed account still has storage') }
      finally { check.webContents.close() }
    }, accounts[0].id)
    await page.reload(); await button('消息').click(); await pick('门店二'); await waitForName('门店二')
    console.log('PASS: independent WebContentsViews and storage, tab cleanup, removal, reload, no guest bridge (offline fixture).')
  } finally { await app?.close(); await rm(profile, { recursive: true, force: true }) }
}
verify().catch(error => { console.error(error); process.exitCode = 1 })
