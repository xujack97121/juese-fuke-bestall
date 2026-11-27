const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { chromium } = require(process.env.PLAYWRIGHT_LIB || 'playwright')
const base = 'http://127.0.0.1:5273'

async function verify() {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'zh-CN' })
    const outside = [], errors = [], requests = []
    await context.route('**/*', route => {
      const url = route.request().url()
      if (/^https?:/.test(url) && new URL(url).origin !== base) { outside.push(url); return route.abort() }
      return route.continue()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => requests.push(request.url()))
    page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`) })
    const home = () => page.getByRole('link', { name: '返回工作台', exact: true }).click()
    const quick = name => page.getByRole('navigation', { name: '角色素材库快捷入口' }).getByRole('link', { name: new RegExp(name) }).click()
    await page.goto(base + '/')
    await page.getByRole('heading', { name: '总控台', exact: true }).waitFor()
    const top = page.getByRole('navigation', { name: '功能标签' })
    const sub = page.getByRole('navigation', { name: 'AI内容子标签' })
    assert.deepEqual(await top.getByRole('link').allTextContents(), ['总控台', '爆款雷达', '获客线索', 'AI内容'])
    for (const tab of ['爆款雷达', '获客线索', 'AI内容']) {
      await top.getByRole('link', { name: tab, exact: true }).click()
      await page.reload(); await page.locator('main.bestall-empty').waitFor()
      assert.equal(await page.locator('main').innerHTML(), '')
      assert.equal(await top.locator('[data-selected=true]').textContent(), tab)
    }
    assert.deepEqual(await sub.getByRole('link').allTextContents(), ['AI生图', '爆款复刻'])
    await sub.getByRole('link', { name: '爆款复刻', exact: true }).click()
    await page.waitForFunction(() => document.querySelectorAll('.wb-print img').length === 3 && [...document.querySelectorAll('.wb-print img')].every(image => image.naturalWidth > 0))
    const stats = await (await context.request.get(base + '/data/stats.json')).json()
    for (const count of Object.values(stats.items)) assert.ok((await page.locator('.wb-shortcuts').innerText()).includes(count.toLocaleString('zh-CN')))
    assert.ok(!requests.some(url => /\/data\/(catalog|pose-zh|costume[^/]*-zh|portrait-zh)\.json/.test(url)), '首页不应加载图库索引')
    for (const width of [1366, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      const columns = await page.locator('.wb-shortcuts').evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length)
      assert.equal(columns, width > 680 ? 4 : 2)
      if (process.env.WB_SCREENSHOTS && width !== 320) await page.screenshot({ path: `${process.env.WB_SCREENSHOTS}/workbench-${width}.png`, fullPage: true })
    }
    await page.setViewportSize({ width: 1366, height: 900 })
    await sub.getByRole('link', { name: '爆款复刻' }).focus()
    await page.keyboard.press('Tab'); assert.equal(await page.locator(':focus').innerText(), '进入素材库')
    await page.keyboard.press('Enter'); await page.getByRole('heading', { name: 'AI 角色参考库', exact: true }).waitFor()
    await home()
    for (const [shortcut, path] of [['动作姿势', '/poses'], ['服装穿搭', '/costumes'], ['人像颜值', '/portraits']]) {
      await quick(shortcut); await page.waitForURL(base + path)
      assert.equal(await sub.locator('[data-selected=true]').textContent(), '爆款复刻')
      assert.equal(await top.locator('[data-selected=true]').textContent(), 'AI内容')
      await page.getByRole('button', { name: '加入配方', exact: true }).first().click()
      await home()
    }
    await quick('角色合成台'); await page.reload()
    await page.getByRole('link', { name: /AI 合成台，已选 3 项参考图/ }).waitFor()
    await page.getByRole('button', { name: '参考拼图', exact: true }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('dialog').getByRole('link', { name: '下载拼图' }).click()
    const sheet = await download
    assert.equal(sheet.suggestedFilename(), 'reference-sheet.jpg')
    const bytes = await fs.readFile(await sheet.path())
    assert.ok(bytes.length > 30000 && bytes[0] === 255 && bytes[1] === 216)
    assert.deepEqual(outside, []); assert.deepEqual(errors, [])
    console.log('PASS: offline previews, counts, responsive layout, keyboard entry, all shortcuts, round-trip recipe and JPEG download')
  } finally { await browser.close() }
}
verify().catch(error => { console.error(error); process.exitCode = 1 })
