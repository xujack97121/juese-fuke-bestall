const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_LIB || 'playwright')

async function verify() {
  const { preview } = await import('vite')
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  const base = `http://127.0.0.1:${server.httpServer.address().port}`
  const browser = await chromium.launch({channel:'chrome'})
  try {
    const page = await browser.newPage({viewport:{width:1280,height:880}, locale:'zh-CN'})
    page.setDefaultTimeout(8000)
    const calls = [], errors = []
    page.on('pageerror', error => errors.push(error.message))
    const png = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 16; return canvas.toDataURL('image/png').split(',')[1] })
    await page.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url())
      if (url.origin === base) return route.continue()
      if (url.origin !== 'https://image.example') {errors.push('Unexpected external request'); return route.abort()}
      const target = url.href
      calls.push(target); assert.equal(request.headers().authorization,'Bearer integration-test')
      if (target.endsWith('/models')) return route.fulfill({json:{data:[{id:'gpt-image-test'},{id:'gpt-text'}]}})
      if (target.endsWith('/generations')) { assert.equal(request.postDataJSON().prompt,'test drawing'); assert.equal(request.postDataJSON().model,'gpt-image-test') }
      else {assert.ok(target.endsWith('/edits')); assert.ok(request.postDataJSON().images.length); assert.equal(request.postDataJSON().model,'gpt-image-test')}
      return route.fulfill({json:{data:[{b64_json:png}]}})
    })
    await page.goto(base + '/ai-images')
    const frame = page.frameLocator('iframe[title="Image Draw AI 工作台"]')
    await frame.getByRole('heading',{name:'文生图工作台'}).waitFor(); assert.deepEqual(calls,[])
    assert.equal(await frame.getByRole('button',{name:/^(设置|外观)$/}).count(), 0)
    await page.getByRole('link',{name:'设置',exact:true}).click()
    await page.getByRole('link',{name:/AI 图片生成模型/}).click()
    await page.waitForURL('**/model-settings?scene=image')
    await page.getByRole('button', {name:/OpenAI GPT Image/}).click()
    await page.locator('input[type=url]:visible').fill('https://image.example/v1')
    await page.locator('input[type=password]:visible').fill('integration-test')
    await page.getByRole('button',{name:'获取图片模型'}).click()
    await page.getByRole('checkbox',{name:'gpt-image-test',exact:true}).check()
    assert.equal(await page.getByRole('checkbox',{name:'gpt-text'}).count(),0)
    await page.getByRole('button',{name:'应用所选模型'}).click()
    await page.getByRole('link', {name: /返回 AI 生图/}).click()
    await frame.locator('textarea').fill('test drawing'); await frame.getByRole('button',{name:'开始生成'}).click()
    await frame.getByText('生成历史 1 张',{exact:true}).waitFor().catch(async error => { console.error('Generation status:', await frame.locator('.status').allTextContents(), calls); throw error })
    const download = page.waitForEvent('download'); await frame.getByRole('button',{name:'下载图片'}).click(); assert.match((await download).suggestedFilename(),/\.png$/)
    await frame.getByRole('button',{name:'导入参考图',exact:true}).click(); await frame.getByRole('button',{name:'开始生成'}).click()
    await frame.getByText('生成历史 2 张',{exact:true}).waitFor()
    await page.reload(); await frame.getByText('生成历史 2 张',{exact:true}).waitFor()
    await frame.getByRole('button',{name:'海报',exact:true}).click(); await frame.getByRole('heading',{name:'海报工作台'}).waitFor()
    await frame.locator('textarea').fill('test drawing'); await frame.getByRole('button',{name:'开始制作'}).click(); await frame.getByText('海报历史 1 张',{exact:true}).waitFor()
    await page.goto(base + '/studio')
    await page.locator('input[type=file][multiple]').setInputFiles({name:'studio.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
    await Promise.all([page.waitForResponse(response => response.url() === 'https://image.example/v1/images/edits'), page.getByRole('button',{name:'生成角色图',exact:true}).click()])
    assert.equal(calls.length,5); assert.deepEqual(errors,[])
    console.log('PASS: configure once, use same model, URL and key for drawing, editing, posters and character generation')
  } finally {await browser.close(); await server.close()}
}
verify().catch(error=>{console.error(error);process.exitCode=1})
