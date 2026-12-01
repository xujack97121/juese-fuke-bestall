const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_LIB || 'playwright')

async function verify() {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await page.goto((process.env.RADAR_TEST_ORIGIN || 'http://127.0.0.1:5273') + '/radar')
    const rising = page.getByRole('button', { name: '热度飙升榜' })
    const response = page.waitForResponse(reply => reply.url().endsWith('/api/radar/douyin/rising'))
    await rising.click()
    const result = await response
    assert.ok(result.ok())
    const data = await result.json()
    await page.getByText(/抖音 · 实时上升热点/).waitFor()
    assert.equal(await rising.getAttribute('aria-pressed'), 'true')
    const rows = page.locator('.radar-hot-list li')
    assert.deepEqual(await rows.locator('a').allTextContents(), data.items.map(item => item.title))
    assert.equal(await rows.locator('.radar-cover').count(), data.items.length)
    if (data.items.length) {
      await page.getByLabel('筛选抖音话题').fill(data.items[0].title)
      assert.equal(await rows.first().locator('a').innerText(), data.items[0].title)
    }
    await page.route('**/api/radar/douyin/rising', route => route.fulfill({ json: { ...data, items: [] } }))
    await page.getByRole('button', { name: '刷新榜单' }).click()
    await page.getByText('抖音当前没有上升热点。').waitFor()
    await page.getByRole('button', { name: '热点总榜' }).click()
    await rows.first().waitFor()
    console.log(`PASS: desktop rising board (${data.items.length} live topics), order, covers, filtering, empty results and return to hot board`)
  } finally { await browser.close() }
}
verify().catch(error => { console.error(error); process.exitCode = 1 })
