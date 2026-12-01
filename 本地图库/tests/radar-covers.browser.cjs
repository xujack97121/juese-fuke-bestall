const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_LIB || 'playwright')

async function verify() {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } })
    const base = process.env.RADAR_TEST_ORIGIN || 'http://127.0.0.1:5273'
    await page.goto(base + '/radar')
    await page.waitForFunction(() => [...document.querySelectorAll('.radar-cover img')].some(image => image.complete && image.naturalWidth > 0), undefined, { timeout: 35000 })
    assert.equal(await page.locator('.radar-cover').count(), await page.locator('.radar-hot-list li').count())
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    console.log('Live board:', await page.locator('.radar-cover').count(), 'preview slots,', await page.locator('.radar-cover img').count(), 'with image URLs')
    await page.route('**/api/radar/douyin', route => route.fulfill({ json: { checkedAt: new Date().toISOString(), provider: '测试', items: [
      { title: '没有配图', url: '', rank: 1, covers: [] }, { title: '失效配图', url: '', rank: 2, covers: ['https://example.invalid/missing.jpg'] },
    ] } }))
    await page.route('https://example.invalid/**', route => route.abort())
    await page.getByRole('button', { name: '刷新榜单' }).click()
    await page.waitForFunction(() => document.querySelectorAll('.radar-cover > span').length === 2 && document.querySelector('.radar-hot-list').textContent.includes('失效配图'))
    await page.getByLabel('筛选抖音话题').fill('没有')
    assert.equal(await page.locator('.radar-hot-list li').count(), 1)
    assert.equal(await page.locator('.radar-cover').innerText(), '暂无封面')
    console.log('PASS: live image, row layout, missing and broken covers, filter')
  } finally { await browser.close() }
}
verify().catch(error => { console.error(error); process.exitCode = 1 })
