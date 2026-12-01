import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createLeadsHandler } from '../server/leads/local.ts'
import { getReport, publish } from '../server/leads/providers.ts'
import { draftError, rangeError } from '../src/leads/model.ts'

const range = { start: '2025-04-01', end: '2025-04-02' }
const config = { account: '10000000000000001', secret: 'fixture', extra: 'cover' }
const draft = { title: '标题', text: '正文<&>', url: 'https://example.org/article' }
test('腾讯账户日报保留长 ID、读取分页、分转元', async () => {
  let page = 0
  const rows = await getReport('tencent', config, range, async input => {
    const url = new URL(String(input)); page++
    assert.equal(url.origin, 'https://api.e.qq.com'); assert.equal(url.searchParams.get('account_id'), config.account)
    assert.equal(url.searchParams.get('page'), String(page)); assert.deepEqual(JSON.parse(url.searchParams.get('date_range')!), { start_date: range.start, end_date: range.end })
    return Response.json({ code: 0, data: { list: [{ date: page === 1 ? range.start : range.end, cost: '1234', view_count: '40', valid_click_count: 3 }], page_info: { total_page: 2 } } })
  })
  assert.equal(page, 2); assert.deepEqual(rows[0], { day: range.end, cost: 12.34, views: 40, clicks: 3 })
})

test('巨量报表解析字符串指标，拒绝缺失值或平台错误', async () => {
  const rows = await getReport('ocean', config, range, async (input, init) => {
    assert.equal(new Headers(init?.headers).get('Access-Token'), config.secret)
    assert.equal(new URL(String(input)).searchParams.get('data_topic'), 'BASIC_DATA')
    return Response.json({ code: 0, data: { rows: [{ dimensions: { stat_time_day: range.start + ' 00:00:00' }, metrics: { stat_cost: '5.60', show_cnt: '20', click_cnt: '0' } }] } })
  })
  assert.deepEqual(rows, [{ day: range.start, cost: 5.6, views: 20, clicks: 0 }])
  await assert.rejects(getReport('ocean', config, range, async () => Response.json({ code: 40100, message: config.secret })), error => !String(error).includes(config.secret) && String(error).includes('40100'))
  await assert.rejects(getReport('ocean', config, range, async () => Response.json({ code: 0, data: { rows: [{ dimensions: { stat_time_day: range.end }, metrics: {} }] } })), /指标/)
})

test('微信创建转义后的图文草稿并提交，不能将受理当作正式发布', async () => {
  const steps: string[] = []
  const result = await publish('wechat', config, draft, async (input, init) => {
    const url = new URL(String(input)); steps.push(url.pathname)
    const payload = JSON.parse(String(init?.body))
    if (steps.length === 1) { assert.equal(payload.secret, config.secret); return Response.json({ access_token: 'temporary' }) }
    assert.equal(url.searchParams.get('access_token'), 'temporary')
    if (steps.length === 2) { assert.equal(payload.articles[0].content, '<p>正文&lt;&amp;&gt;</p>'); assert.equal(payload.articles[0].thumb_media_id, 'cover'); return Response.json({ media_id: 'draft1' }) }
    assert.equal(payload.media_id, 'draft1'); return Response.json({ errcode: 0, publish_id: 1000001 })
  })
  assert.deepEqual(steps, ['/cgi-bin/stable_token', '/cgi-bin/draft/add', '/cgi-bin/freepublish/submit'])
  assert.deepEqual(result, { state: 'submitted', id: '1000001' })
})

test('微博仅在有发布回执时成功，不会自动重试', async () => {
  const result = await publish('weibo', { ...config, extra: '203.0.113.4' }, draft, async (input, init) => {
    assert.equal(String(input), 'https://api.weibo.com/2/statuses/share.json')
    assert.ok(init?.body instanceof URLSearchParams)
    assert.equal(init.body.get('status'), `${draft.title}\n${draft.text}\n${draft.url}`)
    assert.equal(init.body.get('rip'), '203.0.113.4')
    return Response.json({ idstr: '700000000000000123' })
  })
  assert.deepEqual(result, { state: 'published', id: '700000000000000123' })
  await assert.rejects(publish('weibo', config, draft, async () => Response.json({})), /核实/)
  let calls = 0
  await assert.rejects(publish('wechat', config, draft, async () => { calls++; return Response.json({ errcode: 40164 }) }), /40164/)
  assert.equal(calls, 1)
})

test('过滤无效日期范围和不符合平台要求的内容', () => {
  assert.equal(rangeError(range), undefined)
  for (const invalid of [{ start: '2025-02-31', end: '2025-03-08' }, { start: range.end, end: range.start }, { start: range.start, end: '2025-05-02' }]) assert.ok(rangeError(invalid))
  assert.ok(draftError('weibo', { ...draft, url: '' })); assert.ok(draftError('weibo', { ...draft, text: '#话题#' })); assert.ok(draftError('weibo', { ...draft, text: '字'.repeat(141) }))
  assert.ok(draftError('wechat', { ...draft, title: '' })); assert.equal(draftError('wechat', { ...draft, url: '' }), undefined)
})

test('本机配置可持久化、更新和移除；不返回密钥或接受跨源写入', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'leads-test-'))
  const fakeFetch = async () => { throw new Error('未预期的平台调用') }
  async function request(action: string, body?: object, headers = {}) {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      url: '/api/leads/' + action, method: body ? 'POST' : 'GET', socket: { remoteAddress: '::1' },
      headers: { host: 'localhost:5173', 'x-bestall-leads': '1', 'content-type': 'application/json', ...headers },
    })
    const res = { statusCode: 200, body: '', setHeader() {}, end(value: string) { this.body = value } }
    await createLeadsHandler(dir, fakeFetch)(req as unknown as IncomingMessage, res as unknown as ServerResponse)
    return res
  }
  try {
    assert.equal((await request('configure', { platform: 'tencent', ...config }, { origin: 'https://example.org' })).statusCode, 403)
    assert.equal((await request('connections', undefined, { 'x-bestall-leads': '' })).statusCode, 403)
    assert.equal((await request('configure', { platform: 'tencent', ...config })).statusCode, 200)
    if (process.platform !== 'win32') assert.equal(statSync(path.join(dir, 'tencent.json')).mode & 0o777, 0o600)
    assert.deepEqual(JSON.parse((await request('connections')).body), { tencent: { account: config.account } })
    assert.equal((await request('configure', { platform: 'tencent', account: '99', secret: '' })).statusCode, 200)
    assert.equal((await request('report', { platform: 'tencent', start: 'oops' })).statusCode, 400)
    assert.equal((await request('remove', { platform: 'tencent' })).body, '{}')
    assert.equal((await request('report', { platform: 'tencent', ...range })).statusCode, 400)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
