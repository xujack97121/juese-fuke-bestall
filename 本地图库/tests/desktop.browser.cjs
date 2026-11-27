const { chromium } = require(process.env.PLAYWRIGHT_LIB || 'playwright')
const { spawn } = require('node:child_process')
const { mkdtemp, readFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')

async function verify() {
  const profile = await mkdtemp(path.join(tmpdir(),'control-center-smoke-'))
  const child = spawn(process.argv[2], [`--user-data-dir=${profile}`, '--remote-debugging-port=0'], {stdio:['ignore','ignore','pipe']})
  let diagnostic = '', browser
  child.stderr.on('data', data => { diagnostic = (diagnostic + data).slice(-4000) })
  try {
    for (let attempt = 0; attempt < 240; attempt++) {
      if (child.exitCode !== null || child.signalCode) throw new Error('应用提前退出：'+diagnostic)
      try {
        const port = (await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]
        browser = await chromium.connectOverCDP('http://127.0.0.1:'+port, {timeout:2000}); break
      } catch { await delay(150) }
    }
    assert.ok(browser, diagnostic)
    const context = browser.contexts()[0]
    const page = context.pages()[0] || await context.waitForEvent('page',{timeout:15000})
    page.setDefaultTimeout(10000)
    await page.getByRole('heading',{name:'总控台',exact:true}).waitFor()
    await page.getByRole('link',{name:'进入爆款复刻'}).click()
    await page.getByRole('navigation',{name:'功能标签'}).getByRole('link',{name:'爆款雷达'}).click()
    await page.reload(); await page.locator('main.bestall-empty').waitFor()
    await page.getByRole('navigation',{name:'功能标签'}).getByRole('link',{name:'总控台'}).click()
    await page.getByRole('link',{name:'进入爆款复刻'}).click()
    await page.waitForFunction(()=>document.querySelectorAll('.wb-print img').length===3 && [...document.querySelectorAll('.wb-print img')].every(img=>img.naturalWidth>0))
    await page.getByRole('link',{name:'进入素材库'}).click()
    await page.getByRole('heading',{name:'AI 角色参考库'}).waitFor()
    const stats = await page.evaluate(async()=> (await fetch('/data/stats.json')).json())
    assert.equal(stats.totalFiles,12392)
    await page.getByRole('link',{name:'返回工作台',exact:true}).click()
    const home=()=>page.getByRole('link',{name:'返回工作台',exact:true}).click()
    for(const label of ['动作姿势','服装穿搭','人像颜值']) {
      await page.getByRole('navigation',{name:'角色素材库快捷入口'}).getByRole('link',{name:new RegExp(label)}).click()
      await page.getByRole('button',{name:'加入配方',exact:true}).first().click(); await home()
    }
    await page.getByRole('link',{name:/角色合成台/}).click()
    await page.getByRole('button',{name:'参考拼图',exact:true}).click()
    assert.match(await page.getByRole('link',{name:'下载拼图'}).getAttribute('href'),/^data:image\/jpeg;base64,/)
    console.log('PASS: packaged window, navigation, three local previews, local catalogs, three references and JPEG collage.')
  } finally { await browser?.close(); child.kill() }
}
verify().catch(error=>{console.error(error);process.exitCode=1})
