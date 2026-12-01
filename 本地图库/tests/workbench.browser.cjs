const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { chromium } = require(process.env.PLAYWRIGHT_LIB || 'playwright')
const base = 'http://127.0.0.1:5273'

async function verify() {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'zh-CN' })
    const outside = [], errors = []
    await context.route('**/*', route => {
      const url = route.request().url()
      if (/^https?:/.test(url) && new URL(url).origin !== base) { outside.push(url); return route.abort() }
      return route.continue()
    })
    await context.route('**/api/radar/douyin', route => route.fulfill({ json: { items: [], checkedAt: new Date().toISOString() } }))
    await context.route('**/api/leads/connections', route => route.fulfill({ json: {} }))
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`) })
    const gallery = page.getByRole('heading', { name: 'AI 角色参考库', exact: true })
    const category = name => page.getByRole('link').filter({ has: page.getByRole('heading', { name: new RegExp(name) }) })
    await page.goto(base + '/')
    await page.getByRole('heading', { name: '我的项目', exact: true }).waitFor()
    await page.getByRole('link', { name: '进入爆款复刻' }).click()
    await gallery.waitFor(); await page.waitForURL(base + '/gallery')
    await page.getByRole('link', { name: '返回工作台', exact: true }).click(); await page.waitForURL(base + '/')
    await page.goto(base + '/workbench'); await gallery.waitFor(); await page.waitForURL(base + '/gallery')
    await page.goBack(); await page.waitForURL(base + '/')
    const top = page.getByRole('navigation', { name: '功能标签' })
    const sub = page.getByRole('navigation', { name: 'AI内容子标签' })
    assert.deepEqual(await top.getByRole('link').allTextContents(), ['总控台', '热点雷达', '获客线索', 'AI内容'])
    for (const tab of ['热点雷达', '获客线索', 'AI内容']) {
      await top.getByRole('link', { name: tab, exact: true }).click()
      await page.reload()
      if (tab === 'AI内容') await page.frameLocator('iframe[title="Image Draw AI 工作台"]').getByRole('heading', { name: '文生图工作台' }).waitFor()
      else if (tab === '热点雷达') await page.getByRole('navigation', { name: '热点雷达子功能' }).waitFor()
      else await page.getByRole('navigation', { name: '获客线索板块' }).waitFor()
      assert.equal(await top.locator('[data-selected=true]').textContent(), tab)
    }
    assert.deepEqual(await sub.getByRole('link').allTextContents(), ['AI生图', '爆款复刻'])
    const replica = sub.getByRole('link', { name: '爆款复刻', exact: true })
    assert.equal(await replica.getAttribute('href'), '/gallery')
    await replica.focus(); await page.keyboard.press('Enter'); await gallery.waitFor()
    await page.waitForURL(base + '/gallery')
    const stats = await (await context.request.get(base + '/data/stats.json')).json()
    for (const [name, count] of Object.entries(stats.items)) {
      const card = category(name)
      assert.ok((await card.innerText()).includes(count.toLocaleString('zh-CN')))
      await card.locator('img').first().evaluate(image => image.decode())
    }
    for (const width of [1366, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (process.env.WB_SCREENSHOTS && width !== 320) await page.screenshot({ path: `${process.env.WB_SCREENSHOTS}/gallery-${width}.png`, fullPage: true })
    }
    await page.setViewportSize({ width: 1366, height: 900 })
    for (const [shortcut, path] of [['动作姿势', '/poses'], ['服装穿搭', '/costumes'], ['人像颜值', '/portraits']]) {
      await category(shortcut).click(); await page.waitForURL(base + path)
      assert.equal(await sub.locator('[data-selected=true]').textContent(), '爆款复刻')
      assert.equal(await top.locator('[data-selected=true]').textContent(), 'AI内容')
      await page.getByRole('button', { name: '加入配方', exact: true }).first().click()
      await replica.click(); await gallery.waitFor()
    }
    await page.getByRole('link', { name: /AI 合成台，已选 3 项参考图/ }).click(); await page.waitForURL(base + '/studio'); await page.reload()
    await page.getByRole('link', { name: /AI 合成台，已选 3 项参考图/ }).waitFor()
    await page.getByRole('button', { name: '参考拼图', exact: true }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('dialog').getByRole('link', { name: '下载拼图' }).click()
    const sheet = await download
    assert.equal(sheet.suggestedFilename(), 'reference-sheet.jpg')
    const bytes = await fs.readFile(await sheet.path())
    assert.ok(bytes.length > 30000 && bytes[0] === 255 && bytes[1] === 216)
    assert.deepEqual(outside, []); assert.deepEqual(errors, [])
    console.log('PASS: direct gallery entries, legacy redirect and back, offline previews, counts, responsive layout, round-trip recipe and JPEG download')
  } finally { await browser.close() }
}
verify().catch(error => { console.error(error); process.exitCode = 1 })
