import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { accountLimit, accountStore, allowedWechatURL } from '../desktop/wechat-policy.mjs'

test('仅允许微信网页导航及 HTTPS 官方资源，不开放本机或任意地址', () => {
  for (const url of ['https://wx.qq.com/', 'https://wx2.qq.com/', 'https://web.wechat.com/']) assert.equal(allowedWechatURL(url), true)
  for (const url of ['https://wx.qq.com.example.com', 'https://localhost', 'https://127.0.0.1', 'file:///tmp/test', 'http://wx.qq.com', 'https://wx.qq.com:8443', 'https://wx.qq.com@evil.test']) {
    assert.equal(allowedWechatURL(url), false); assert.equal(allowedWechatURL(url, true), false)
  }
  assert.equal(allowedWechatURL('https://login.wx.qq.com/', true), true)
  assert.equal(allowedWechatURL('https://example.qq.com/'), false)
})

test('账号备注持久化、唯一 ID、容量限制、单独移除以及损坏保护', context => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wechat-store-')); context.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'accounts.json'), store = accountStore(file)
  const first = store.add(' 客服一 '), second = store.add('客服二')
  assert.equal(first.name, '客服一'); assert.notEqual(first.id, second.id)
  assert.deepEqual(accountStore(file).list(), [first, second]); assert.throws(() => store.add('客服一'), /相同/)
  assert.throws(() => store.add('  ')); assert.throws(() => store.add('长'.repeat(25)))
  for (let index = 2; index < accountLimit; index++) store.add(String(index))
  assert.throws(() => store.add('超出'), /最多/); store.remove(first.id)
  assert.throws(() => store.require(first.id)); store.require(second.id)
  assert.notEqual(store.add('客服一').id, first.id)
  writeFileSync(file, 'not json'); assert.throws(() => store.add('覆盖'), /无法读取/)
})
