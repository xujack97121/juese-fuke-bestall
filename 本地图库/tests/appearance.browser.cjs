const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_LIB || 'playwright')

async function verify() {
  const { preview } = await import('vite')
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  const base = `http://127.0.0.1:${server.httpServer.address().port}`
  let browser
  try {
    browser = await chromium.launch({ channel: 'chrome' })
    const context = await browser.newContext({ colorScheme: 'light', locale: 'zh-CN' })
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== base) return route.abort()
      if (url.pathname.startsWith('/api/')) return route.fulfill({status:503, json:{ error:'offline test' }})
      return route.continue()
    })
    const settings = await context.newPage(), work = await context.newPage()
    await settings.goto(base)
    await settings.evaluate(() => localStorage.setItem('image-draw-ai-theme', 'dark'))
    await settings.goto(base + '/model-settings?scene=draw')
    const appearance = settings.getByRole('group', { name: '主题外观' })
    const dark = appearance.getByRole('button', { name: '夜间模式' }), light = appearance.getByRole('button', { name: '日间模式' })
    assert.equal(await dark.getAttribute('aria-pressed'), 'true')
    await settings.getByRole('heading', { name: 'AI 图片生成模型' }).waitFor()
    await work.goto(base + '/ai-images')
    const draw = work.frameLocator('iframe[title="Image Draw AI 工作台"]')
    const waitTheme = mode => Promise.all([settings, work, draw].map(doc => doc.locator(`html[data-theme=${mode}]`).waitFor()))
    await waitTheme('dark')
    assert.equal(await draw.getByRole('button', { name: /^(设置|外观)$/ }).count(), 0)
    assert.equal(await work.getByRole('link', { name:'设置', exact:true }).count(), 1)
    await light.click(); await waitTheme('light')
    await dark.click(); await waitTheme('dark')
    await settings.reload(); assert.equal(await dark.getAttribute('aria-pressed'), 'true')
    await appearance.getByRole('button', { name: '跟随系统' }).click(); await waitTheme('light')
    for (const page of [settings, work]) await page.emulateMedia({ colorScheme: 'dark' })
    await waitTheme('dark')
    await light.click(); await waitTheme('light')
    for (const [path, surface] of [['/', '.wb'], ['/radar', '.radar'], ['/leads', '.ld'], ['/model-settings', '.mc'], ['/gallery', 'body']]) {
      await work.goto(base + path)
      const background = () => work.locator(surface).evaluate(element => getComputedStyle(element).backgroundColor)
      const day = await background(); await dark.click(); await work.locator('html[data-theme=dark]').waitFor()
      assert.notEqual(await background(), day, path + ' must repaint its surface')
      await light.click(); await work.locator('html[data-theme=light]').waitFor()
    }
    console.log('PASS: legacy preference, one settings entry, three theme modes, cross-tab and iframe sync, persistence, route colors')
  } finally { await browser?.close(); await server.close() }
}
verify().catch(error => { console.error(error); process.exitCode = 1 })
