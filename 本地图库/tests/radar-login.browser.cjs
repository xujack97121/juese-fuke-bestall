const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_LIB || 'playwright')

async function verify() {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage()
    let signedIn = false, checks = 0, failNext = false
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lp8AAAAASUVORK5CYII='
    await page.route('**/api/radar/**', route => {
      const action = new URL(route.request().url()).pathname
      if (action.endsWith('/topics')) return route.fulfill({ json: { today: '2026-12-01', date: '2026-12-01', fields: [], wanted: [], missing: [], items: [], dates: [] } })
      if (action.endsWith('/status')) {
        checks++
        if (failNext) { failNext = false; return route.fulfill({ status: 503, json: { error: '临时失败' } }) }
        return route.fulfill({ json: { loggedIn: signedIn, image: '' } })
      }
      if (action.endsWith('/qr')) return route.fulfill({ json: { loggedIn: false, image } })
      return route.fulfill({ json: { items: [], checkedAt: new Date().toISOString() } })
    })
    await page.goto((process.env.RADAR_TEST_ORIGIN || 'http://127.0.0.1:5273') + '/radar')
    await page.getByRole('button', { name: '小红书笔记' }).click()
    await page.getByText('尚未登录', { exact: true }).waitFor()
    await page.getByRole('button', { name: '获取登录二维码' }).click()
    const qr = page.getByAltText('小红书登录二维码')
    await qr.waitFor()
    await page.getByLabel('笔记关键词').fill('穿搭')
    const search = page.getByRole('button', { name: '搜索笔记' })
    assert.equal(await search.isEnabled(), false)
    failNext = true
    await page.getByText(/正在自动重试/).waitFor()
    await page.getByRole('button', { name: '抖音热点' }).click()
    const previousChecks = checks
    await page.clock.install(); await page.clock.fastForward(10000)
    assert.equal(checks, previousChecks)
    signedIn = true
    await page.getByRole('button', { name: '小红书笔记' }).click()
    await page.clock.fastForward(3100)
    await page.getByText('账号已连接', { exact: true }).waitFor()
    assert.equal(await qr.count(), 0); assert.equal(await search.isEnabled(), true)
    const finalChecks = checks
    await page.clock.fastForward(10000); assert.equal(checks, finalChecks)
    await page.reload(); await page.getByRole('button', { name: '小红书笔记' }).click()
    await page.getByText('账号已连接', { exact: true }).waitFor(); assert.equal(await qr.count(), 0)
    console.log('PASS: automatic session check, scan detection, temporary failure, pause/resume and stop after login')
  } finally { await browser.close() }
}
verify().catch(error => { console.error(error); process.exitCode = 1 })
