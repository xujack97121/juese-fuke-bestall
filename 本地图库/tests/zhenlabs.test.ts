import assert from 'node:assert/strict'
import { test } from 'node:test'
import { discoverRelayModels, generateRelayImage, imageModelIds, relayModelOptions, relayOrigin, RELAY_BASE, withRelayCatalog } from '../src/services/zhenlabs'
import { handleProxy } from '../functions/api/proxy'

test('relay discovery uses the explicit catalog, no generation and scoped headers', async (context) => {
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/proxy')
    const headers = new Headers(init.headers)
    assert.equal(headers.get('x-target-url'), RELAY_BASE + '/models')
    assert.equal(headers.get('authorization'), 'Bearer test')
    assert.equal(headers.get('x-openai-actor-authorization'), 'local-image-extension')
    assert.equal(init.method, 'GET')
    assert.equal(init.body, undefined)
    return Response.json({data: [{id: 'gpt-6.1-sol'}, {id: 'gpt-image-2'}, {id: 'gpt-image-2'}, {}]})
  })
  assert.deepEqual(await discoverRelayModels(RELAY_BASE, 'test', true), ['gpt-image-2'])
})

test('output capabilities take precedence over ID guesses; input-only models are excluded', () => {
  assert.deepEqual(imageModelIds([
    {id: 'alias-1', architecture: {output_modalities: ['image']}},
    {id: 'alias-2', capabilities: {image_generation: true}},
    {id: 'gpt-image-1', output_modalities: ['text']},
    {id: 'vision-model', architecture: {input_modalities: ['image'], output_modalities: ['text']}},
    {id: 'gemini-2.5-flash-image-preview'}, {id: 'image-embedding'}, {id: 'org/FLUX.1-dev'},
  ]), ['alias-1', 'alias-2', 'gemini-2.5-flash-image-preview', 'org/FLUX.1-dev'])
})

test('text-only catalog stays empty; old custom selection is retained only when discovered', () => {
  const old = {baseUrl: RELAY_BASE, apiKey: '', model: 'custom', customModel: 'gpt-image-2'}
  const ids = imageModelIds([{id: 'gpt-6.1-sol'}, {id: 'qwen-vl'}])
  assert.deepEqual(relayModelOptions(ids), [])
  assert.equal(withRelayCatalog(old, ids).model, '')
  assert.equal(withRelayCatalog(old, ['dall-e-3', 'gpt-image-2']).model, 'gpt-image-2')
  assert.equal(withRelayCatalog(old, ['alias-1']).model, 'alias-1')
})

test('custom catalog uses its own prefix and never receives the vendor actor header', async (context) => {
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://relay.example/custom/v1/models')
    assert.equal(new Headers(init.headers).has('x-openai-actor-authorization'), false)
    return Response.json({data: []})
  })
  assert.deepEqual(await discoverRelayModels(' https://relay.example/custom/v1/ ', 'test', false), [])
  for (const invalid of ['http://relay.example', 'https://user@relay.example', 'https://relay.example/?token=test', '']) assert.equal(relayOrigin(invalid), '')
})

test('GPT Image reference edits go to the dedicated endpoint as ordered multipart files, once', async (context) => {
  const refs = ['data:image/png;base64,AA==', 'data:image/jpeg;base64,AQ==', 'data:image/webp;base64,Ag==']
  const fetchMock = context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/proxy')
    const headers = new Headers(init.headers)
    assert.equal(headers.get('x-target-url'), RELAY_BASE + '/images/edits')
    assert.equal(headers.has('content-type'), false)
    assert.equal(init.method, 'POST')
    const body = init.body as FormData
    assert.equal(body.get('model'), 'gpt-image-2.6-sunburst')
    assert.equal(body.get('prompt'), 'draw')
    assert.deepEqual([...body.keys()], ['model', 'prompt', 'image[]', 'image[]', 'image[]'])
    const images = body.getAll('image[]') as File[]
    assert.deepEqual(images.map(file => file.name), ['ref_1.png', 'ref_2.jpg', 'ref_3.webp'])
    assert.deepEqual(await Promise.all(images.map(async file => [...new Uint8Array(await file.arrayBuffer())])), [[0], [1], [2]])
    return Response.json({data: [{b64_json: 'AA=='}]})
  })
  assert.equal(await generateRelayImage(RELAY_BASE, 'demo', true, 'gpt-image-2.6-sunburst', refs, 'draw'), refs[0])
  assert.equal(fetchMock.mock.callCount(), 1)
})

test('edit errors surface the upstream message and redact credentials without resubmitting', async (context) => {
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => Response.json({error: {message: 'Invalid input format. Bearer sensitive-test-key', code: 'bad_image'}}, {status: 400}))
  await assert.rejects(generateRelayImage(RELAY_BASE, 'sensitive-test-key', true, 'gpt-image-2.6-sunburst', ['data:image/png;base64,AA=='], 'draw'), (error: Error) => {
    assert.match(error.message, /400 .*images\/edits.*Invalid input format.*bad_image/)
    assert.ok(!error.message.includes('sensitive-test-key'))
    return true
  })
  assert.equal(fetchMock.mock.callCount(), 1)
})

test('other Responses generation still selects image tool without response storage', async (context) => {
  const reference = 'data:image/png;base64,AA=='
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://relay.example/v1/responses')
    const body = JSON.parse(String(init.body))
    assert.equal(body.model, 'image-tool-alias')
    assert.equal(body.store, false)
    assert.equal(body.input[0].content[0].image_url, reference)
    assert.deepEqual(body.tool_choice, {type: 'image_generation'})
    assert.ok(body.tools.some((tool: {type: string; external_web_access?: boolean}) => tool.type === 'web_search' && tool.external_web_access))
    return Response.json({output: [{type: 'image_generation_call', result: 'AA=='}]})
  })
  assert.equal(await generateRelayImage('https://relay.example/', 'test', false, 'image-tool-alias', [reference], 'draw'), reference)
})

test('desktop proxy forwards edit form with its boundary and preserves useful upstream errors', async (context) => {
  const form = new FormData()
  form.append('model', 'gpt-image-2.6-sunburst')
  form.append('image', new Blob(['fixture'], {type:'image/png'}), 'ref.png')
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, RELAY_BASE + '/images/edits')
    assert.ok(init.body instanceof Uint8Array)
    const forwarded = await new Request(url, init).formData()
    assert.equal((forwarded.get('image') as File).name, 'ref.png')
    return Response.json({error: {message: 'Missing prompt'}}, {status: 400})
  })
  const resp = await handleProxy({request: new Request('http://localhost/api/proxy', {method:'POST', headers:{'x-target-url':RELAY_BASE + '/images/edits'}, body:form})})
  assert.equal(resp.status, 400)
  assert.equal((await resp.json()).error.message, 'Missing prompt')
})

test('proxy restricts relay routes and never forwards its actor to other providers', async (context) => {
  const forwarded: Array<string | null> = []
  context.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    forwarded.push(new Headers(init.headers).get('x-openai-actor-authorization'))
    return Response.json({})
  })
  const request = (target: string) => handleProxy({ request: new Request('http://localhost/api/proxy', { headers: {
    'x-target-url': target, 'x-openai-actor-authorization': 'do-not-forward',
  } }) })
  assert.equal((await request(RELAY_BASE + '/responses')).status, 403)
  assert.equal((await request(RELAY_BASE + '/models')).status, 200)
  assert.equal((await request('https://api.openai.com/v1/models')).status, 200)
  assert.deepEqual(forwarded, ['local-image-extension', null])
})
