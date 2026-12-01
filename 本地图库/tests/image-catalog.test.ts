import assert from 'node:assert/strict'
import test from 'node:test'
import { models, type Provider } from '../src/imagedraw/providers.ts'
import { applyWorkflowOverrides, getWorkflowControls, workflowIdentity } from '../src/lib/comfyWorkflowParameters.ts'

const provider: Provider = { id: 'test', name: 'test', enabled: true, api_key: 'fixture', base_url: 'https://catalog.example', kind: 'openai', useProxy: false }

test('百炼和方舟使用真实的同域目录，拒绝将混元签名凭据发送到目录', async context => {
  const targets: string[] = []
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.method, 'GET'); assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture'); targets.push(url)
    return Response.json({ data: [{ id: 'qwen-image-custom' }, { id: 'doubao-seedream-fresh' }, { id: 'text' }] })
  })
  for (const [kind, path] of [['dashscope', '/api/v1/services/aigc/image-generation/generation'], ['volcengine-ark', '/api/v3/images/generations']]) {
    assert.deepEqual(await models({ ...provider, kind, base_url: provider.base_url + path }), [{id:'qwen-image-custom'}, {id:'doubao-seedream-fresh'}])
  }
  await assert.rejects(models({ ...provider, kind:'tencent-hunyuan', api_key:'id:secret' }), /不支持/)
  assert.deepEqual(targets, ['https://catalog.example/compatible-mode/v1/models', 'https://catalog.example/api/v3/models'])
})

test('Gemini 使用原生鉴权，读取后续列表页，不将 page token 当作目标地址', async context => {
  const token = 'https://other.example', targets: string[] = []
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers); assert.equal(headers.get('x-goog-api-key'), 'fixture'); assert.equal(headers.has('authorization'), false)
    targets.push(url); return Response.json(targets.length === 1 ? { models: [{name:'models/text'}], nextPageToken: token } : {models: [{name:'models/gemini-test-image'}]})
  })
  assert.deepEqual(await models({...provider, kind:'google-gemini'}), [{id:'gemini-test-image'}])
  assert.deepEqual(targets, [provider.base_url + '/models', provider.base_url + '/models?pageToken=' + encodeURIComponent(token)])
})

test('工作流可替换未安装的原始基础模型，仅应用该节点实际列出的模型', () => {
  const json = JSON.stringify({ '4': {class_type:'UNETLoader', inputs:{unet_name:'not-installed'}} })
  const schemas = { UNETLoader:{ input:{required:{unet_name:[['installed-a','installed-b']]}}} }
  assert.deepEqual(getWorkflowControls(json, schemas)[0].options, ['installed-a','installed-b'])
  for (const model of ['installed-b','unknown']) {
    const applied = applyWorkflowOverrides(json, { workflowId:workflowIdentity(json), values:{'4':{unet_name:model}} }, schemas)
    assert.equal(JSON.parse(applied)['4'].inputs.unet_name, model === 'installed-b' ? model : 'not-installed')
  }
})
