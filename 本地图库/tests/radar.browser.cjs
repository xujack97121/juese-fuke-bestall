const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_LIB || 'playwright')

async function verify() {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(process.env.RADAR_TEST_ORIGIN || 'http://127.0.0.1:5273')
    await page.getByRole('link', { name: '进入热点雷达' }).click()
    const board = page.getByRole('article', { name: '抖音热点榜' })
    await board.getByLabel('筛选抖音话题').waitFor()
    assert.doesNotMatch(await board.innerText(), /TREND MONITOR|抖音热点榜|按榜位查看热门话题|TrendRadar/i)
    const first = page.locator('.radar-list li a').first()
    await first.waitFor({ timeout: 35000 })
    const title = await first.textContent()
    await page.getByLabel('筛选抖音话题').fill(title)
    assert.equal(await page.locator('.radar-list li').count(), 1)
    await page.getByRole('button', { name: '小红书笔记' }).click()
    const notes = page.getByRole('article', { name: '小红书笔记搜索' })
    await notes.getByLabel('笔记关键词').waitFor()
    assert.doesNotMatch(await notes.innerText(), /NOTE RESEARCH|小红书笔记搜索|使用自己的账号按关键词|xiaohongshu-mcp/i)
    await page.getByText(/^(尚未登录|账号已连接)$/).waitFor({ timeout: 65000 })
    if (await page.getByText('尚未登录', { exact: true }).count()) {
      assert.equal(await page.getByRole('button', { name: '搜索笔记' }).isEnabled(), false)
      await page.getByRole('button', { name: '获取登录二维码' }).click()
      await page.getByAltText('小红书登录二维码').waitFor({ timeout: 65000 })
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.getByRole('button', { name: '抖音热点' }).click()
    assert.equal(await page.getByLabel('筛选抖音话题').inputValue(), title)
    assert.deepEqual(errors, [])
    console.log('PASS: live board, filtering, account status, mobile layout and channel switch')
  } finally { await browser.close() }
}
verify().catch(error => { console.error(error); process.exitCode = 1 })
