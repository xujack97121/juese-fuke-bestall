const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_LIB || 'playwright')

async function verify() {
  const { preview } = await import('vite')
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  const base = `http://127.0.0.1:${server.httpServer.address().port}`
  let browser
  try {
    browser = await chromium.launch({ channel: 'chrome' })
    const page = await browser.newPage({ viewport: { width: 1280, height: 880 } })
    page.setDefaultTimeout(7000)
    const calls = [], errors = [], catalogs = []
    page.on('pageerror', err => errors.push(err.message))
    await page.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url())
      if (url.origin === base) return route.continue()
      const catalogModel = { 'https://relay.example/v1/models': 'text-test', 'https://voice.example/catalog/voices': 'voice-test', 'https://video.example/models': 'video-test' }[url.href]
      if (catalogModel) {
        catalogs.push(url.href); assert.equal(request.method(), 'GET'); assert.equal(request.headers().authorization, `Bearer ${catalogModel}-key`)
        return route.fulfill({ json: { data: [{id: catalogModel}, {id: catalogModel + '-alt'}] } })
      }
      if (url.href === 'https://relay.example/v1/responses') {
        calls.push([request.headers().authorization, request.postDataJSON()])
        return route.fulfill({ json: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK' }] }] } })
      }
      errors.push(url.origin); await route.abort()
    })
    const settings = page.getByRole('link', { name: '设置', exact: true })
    await page.goto(base + '/workbench')
    for (const width of [1280, 901, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 880 }); const rect = await settings.boundingBox()
      assert.ok(rect && rect.x + rect.width <= width && rect.y < 64, `右上角入口：${width}px`)
    }
    await settings.click(); await page.getByRole('heading', { name: '设置', exact: true }).waitFor()
    assert.equal(await page.getByRole('navigation', { name: 'AI内容子标签' }).count(), 0)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const form = page.locator('.mc-card:visible'), select = name => page.getByRole('navigation', { name: '模型配置类别' }).getByRole('link', { name: new RegExp(name) }).click()
    for (const [name, url, model] of [['LLM 模型', 'https://relay.example/v1', 'text-test'], ['声音克隆模型', 'https://voice.example/clone', 'voice-test'], ['视频生成模型', 'https://video.example/create', 'video-test']]) {
      await select(name); await form.getByLabel('服务 URL').fill(url)
      if (name === '声音克隆模型') { await form.locator('summary').click(); await form.getByLabel('列表路径').fill('/catalog/voices') }
      await form.getByLabel('API Key').fill(model + '-key'); await form.getByRole('button', { name: '获取模型列表' }).click()
      await form.getByRole('checkbox', {name:model+'-alt', exact:true}).check(); await form.getByRole('checkbox', {name:model, exact:true}).check()
      await form.getByLabel('默认调用模型').selectOption(model)
      assert.equal(await form.getByLabel('模型 ID').inputValue(), '')
      await form.getByRole('button', {name:'应用所选模型'}).click(); await form.getByText('配置已保存到本机。').waitFor()
    }
    await page.reload(); await select('LLM 模型'); await form.getByText('已配置', {exact:true}).waitFor(); assert.deepEqual(calls, [])
    assert.equal(await form.getByLabel('API Key').inputValue(), '')
    assert.equal(await form.getByRole('checkbox', {name:'text-test-alt'}).isChecked(), true)
    assert.equal(await form.getByLabel('默认调用模型').inputValue(), 'text-test')
    assert.equal(catalogs.length, 3); await form.getByRole('button', { name: '获取模型列表' }).click(); await form.getByRole('button', { name: '获取模型列表' }).waitFor()
    assert.equal(catalogs.length, 4)
    page.once('dialog', dialog => dialog.accept()); await form.getByRole('button', { name: '测试调用' }).click()
    await form.getByText('测试成功，模型已返回文本。').waitFor()
    assert.deepEqual(calls, [['Bearer text-test-key', { model: 'text-test', input: '仅回复 OK' }]])
    await form.getByLabel('服务 URL').fill('https://other.example/v1'); await form.getByRole('button', { name: '保存配置' }).click()
    await form.getByRole('alert').getByText(/API Key/).waitFor()
    await select('声音克隆模型'); assert.equal(await form.getByLabel('模型 ID').inputValue(), 'voice-test')
    page.once('dialog', dialog => dialog.accept()); await form.getByRole('button', { name: '清除配置' }).click()
    await form.getByText('未配置', {exact:true}).waitFor()
    await page.goto(base + '/settings'); await page.waitForURL('**/model-settings?scene=image'); await page.getByRole('heading', { name: 'AI 图片生成模型' }).waitFor()
    await page.setViewportSize({width:1280,height:880})
    await page.getByRole('button', {name:/OpenAI GPT Image/}).click()
    await page.locator('input[type=url]:visible').fill('https://studio.example/v1')
    await page.locator('input[type=password]:visible').fill('studio-test-key')
    await page.getByRole('link', {name:'返回合成台'}).click()
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
    let studioRequest
    await page.route('https://studio.example/v1/images/edits', route => {
      studioRequest = route.request(); return route.fulfill({json:{data:[{b64_json:png}]}})
    })
    await page.locator('input[type=file][multiple]').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
    await Promise.all([page.waitForResponse(response => response.url() === 'https://studio.example/v1/images/edits'),
      page.getByRole('button', {name:'生成角色图', exact:true}).click()])
    assert.equal(studioRequest.headers().authorization, 'Bearer studio-test-key'); assert.match(studioRequest.postDataJSON().model, /^gpt-image-/)
    assert.deepEqual(errors, [])
    console.log('PASS: global entry, discovery and multi-selection in three profiles, saved credentials, active relay model, origin isolation and legacy settings')
  } finally { await browser?.close(); await server.close() }
}
verify().catch(error => { console.error(error); process.exitCode = 1 })
