import assert from 'node:assert/strict'
import test from 'node:test'
import { catalogEndpoint, discoverConnectionModels, modelRequest, readConnection, removeConnection, requestEndpoint, saveConnection, type ModelConnection } from '../src/services/modelConnections.ts'

const llm: ModelConnection = { protocol: 'responses', url: 'https://relay.example/v1', model: 'text-test', apiKey: 'test-key' }
const voice: ModelConnection = { protocol: 'multipart', url: 'https://voice.example/clone', model: 'voice-test', apiKey: 'voice-key' }
const video: ModelConnection = { protocol: 'json', url: 'https://video.example/create/', model: 'video-test', apiKey: 'video-key' }
function memoryStorage() {
  const data = new Map<string, string>()
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) } as Storage
}

test('中转站支持根地址、自定义前缀及完整端点，拒绝协议错配与不安全的 URL', () => {
  for (const raw of ['https://relay.example', llm.url, `${llm.url}/responses/`]) assert.equal(requestEndpoint('responses', raw), `${llm.url}/responses`)
  assert.equal(requestEndpoint('chat', 'https://relay.example/custom/v2'), 'https://relay.example/custom/v2/chat/completions')
  assert.equal(requestEndpoint('json', video.url), video.url)
  for (const raw of [`${llm.url}/chat/completions`, 'file:///abc', 'http://relay.example/', 'https://user:pass@relay.example/', `${llm.url}?key=test`, `${llm.url}#frag`]) assert.throws(() => requestEndpoint('responses', raw))
  assert.throws(() => requestEndpoint('multipart', 'https://voice.example'))
})

test('按类别保存、更新、换域名和清除密钥；失败不覆盖旧配置', () => {
  const storage = memoryStorage()
  saveConnection('llm', llm, storage); saveConnection('voice', voice, storage); saveConnection('video', video, storage)
  assert.equal(saveConnection('llm', { ...llm, model: 'updated', apiKey: '' }, storage).apiKey, llm.apiKey)
  assert.throws(() => saveConnection('llm', { ...llm, url: 'https://other.example', apiKey: '' }, storage), /API Key/)
  assert.equal(readConnection('llm', storage)?.model, 'updated')
  assert.equal(saveConnection('llm', { ...llm, url: 'http://localhost:3333', apiKey: '' }, storage).apiKey, '')
  assert.throws(() => saveConnection('voice', llm, storage)); removeConnection('voice', storage)
  assert.equal(readConnection('voice', storage), null); assert.deepEqual(readConnection('video', storage), video)
})

test('Responses 与 Chat 使用各自的端点、请求体及当前配置的 Bearer 凭据', async () => {
  const responses = modelRequest('llm', llm, 'hello')
  assert.equal(responses.url, `${llm.url}/responses`); assert.equal(responses.headers.get('authorization'), 'Bearer test-key')
  assert.equal(responses.redirect, 'error'); assert.deepEqual(await responses.json(), { model: 'text-test', input: 'hello' })
  const chat = modelRequest('llm', { ...llm, protocol: 'chat' }, 'hello')
  assert.equal(chat.url, `${llm.url}/chat/completions`); assert.deepEqual(await chat.json(), { model: 'text-test', messages: [{ role: 'user', content: 'hello' }] })
})

test('视频保留 JSON 参数；声音克隆按文件表单传输并使用各自模型', async () => {
  const request = modelRequest('video', video, { prompt: 'test', model: 'ignore' })
  assert.deepEqual(await request.json(), { prompt: 'test', model: video.model }); assert.equal(request.url, video.url)
  const form = new FormData(); form.set('sample', new Blob(['sample']), 'sample.wav')
  const upload = modelRequest('voice', voice, form)
  assert.equal(upload.headers.get('authorization'), 'Bearer voice-key'); assert.match(upload.headers.get('content-type')!, /^multipart\/form-data; boundary=/)
  const sent = await upload.formData(); assert.equal(sent.get('model'), voice.model); assert.equal(await (sent.get('sample') as Blob).text(), 'sample'); assert.equal(form.has('model'), false)
})

test('列表路径按协议和版本推导，自定义路径不能跨域传递密钥', () => {
  assert.equal(catalogEndpoint({ ...llm, protocol: 'chat', url: 'https://relay.example/prefix/v2/chat/completions' }), 'https://relay.example/prefix/v2/models')
  assert.equal(catalogEndpoint({ ...voice, url: 'https://voice.example/api/v1/audio/clone' }), 'https://voice.example/api/v1/models')
  assert.equal(catalogEndpoint({ ...voice, url: 'https://voice.example/api/clone/' }), 'https://voice.example/api/models')
  assert.equal(catalogEndpoint({ ...voice, catalogPath: '/catalog/voices' }), 'https://voice.example/catalog/voices')
  for (const catalogPath of ['https://other.example/list', '//other.example/list', '/\\other.example', '/test?token=1']) assert.throws(() => catalogEndpoint({ ...voice, catalogPath }))
})

test('读取目录只发一次 GET 并整理模型 ID；空目录、鉴权失败或格式错误不写入配置', async context => {
  const signal = new AbortController().signal, storage = memoryStorage()
  let response = Response.json({ models: [{id:'voice-next'}, 'voice-next', {name:'voice-other'}, null] })
  const fetchMock = context.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.href, 'https://voice.example/models'); assert.equal(init.method, 'GET'); assert.equal(init.body, undefined)
    assert.equal(init.redirect, 'error'); assert.equal(init.credentials, 'omit'); assert.equal(init.signal, signal)
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer voice-key'); return response
  })
  const ids = await discoverConnectionModels({ ...voice, model: '' } as ModelConnection, signal)
  assert.deepEqual(ids, ['voice-next','voice-other']); assert.equal(fetchMock.mock.callCount(), 1)
  saveConnection('voice', { ...voice, selectedModelIds: ids, model: ids[1] }, storage)
  const config = readConnection('voice', storage)!
  assert.deepEqual(config.selectedModelIds, ids); assert.equal((await modelRequest('voice', config, new FormData()).formData()).get('model'), 'voice-other')
  response = Response.json([]); assert.deepEqual(await discoverConnectionModels(voice, signal), [])
  response = Response.json({ message: 'private' }, { status: 403 }); await assert.rejects(discoverConnectionModels(voice, signal), /HTTP 403/)
  response = new Response('<html/>'); await assert.rejects(discoverConnectionModels(voice, signal), /未返回模型列表/)
  await assert.rejects(discoverConnectionModels({ ...voice, apiKey:'' }, signal), /API Key/)
  assert.deepEqual(readConnection('voice', storage), config)
})
