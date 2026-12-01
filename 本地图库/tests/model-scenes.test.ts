import test from 'node:test'
import assert from 'node:assert/strict'
import { activeDrawProvider, drawModel } from '../src/imagedraw/scene.ts'
import { settingsSearch } from '../src/services/modelScenes.ts'

test('已有生图供应商与默认模型无需复制凭据；显式绑定缺失时不切换供应商', () => {
  const legacy = { id: 'default-openai', name: 'legacy', kind: 'openai', base_url: 'https://example.org', enabled: true, api_key: 'fixture',
    capabilities: JSON.stringify({ image_models: [{ id: 'old' }, { id: 'chosen' }, { id: 'other' }], selected_image_models: ['chosen', 'old'] }) }
  const next = { ...legacy, id: 'next', image_model: 'manual' }
  assert.equal(activeDrawProvider([next, legacy], null), legacy); assert.equal(drawModel(legacy), 'chosen')
  assert.equal(activeDrawProvider([legacy, next], 'next'), next); assert.equal(drawModel(next), 'manual')
  for (const missing of ['next', '']) assert.equal(activeDrawProvider([legacy], missing), undefined)
  assert.equal(activeDrawProvider([{...next, enabled:false}, legacy], 'next'), undefined)
})

test('场景深链接仅接受已注册模型类别', () => {
  for (const scene of ['image', 'llm', 'voice', 'video']) assert.deepEqual(settingsSearch({scene}), {scene})
  for (const scene of ['draw', 'studio']) assert.deepEqual(settingsSearch({scene}), {scene:'image'})
  assert.deepEqual(settingsSearch({scene:'constructor'}), {})
})
