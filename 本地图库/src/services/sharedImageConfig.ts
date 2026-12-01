import type { ApiConfig, ImageProviderId } from '../types/gallery'
import { drawModel } from '../imagedraw/scene'
import type { Provider } from '../imagedraw/providers'

const kinds = { gpt: 'openai-compatible', gemini: 'google-gemini', qwen: 'dashscope', doubao: 'volcengine-ark', hunyuan: 'tencent-hunyuan' } as const

export function imageConnection(config: ApiConfig): Provider {
  const id = config.activeProvider, endpoint = config.providers[id]
  const model = endpoint.model === 'custom' ? endpoint.customModel.trim() : endpoint.model
  let base = endpoint.baseUrl.trim().replace(/\/+$/, '')
  if (id === 'qwen' && !base.endsWith('/api/v1') && !base.includes('/services/aigc/')) base += '/api/v1'
  if (id === 'doubao' && !/\/(?:api\/v3|v1|images\/generations)$/.test(base)) base += '/api/v3'
  if (id === 'gemini' && !/\/v1(?:beta)?$/.test(base)) base += '/v1beta'
  if (id === 'gpt' && /^https?:\/\/[^/]+$/i.test(base)) base += '/v1'
  return { id, kind: Object.hasOwn(kinds, id) ? kinds[id as keyof typeof kinds] : id, name: id, base_url: base, api_key: endpoint.apiKey.trim(), image_model: model, enabled: true, useProxy: config.useProxy }
}

export function importDrawConnection(config: ApiConfig, profile: Provider): Partial<ApiConfig> {
  const id = profile.kind === 'openai' ? 'gpt' : (Object.keys(kinds) as (keyof typeof kinds)[]).find(key => kinds[key] === profile.kind)
  const model = drawModel(profile)
  if (!id || !model || !profile.api_key?.trim()) throw new Error('旧配置缺少可用的协议、模型或密钥，无法导入。')
  const url = new URL(profile.base_url)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('旧配置的服务地址无效。')
  const providers = { ...config.providers, [id]: { baseUrl: profile.base_url, apiKey: profile.api_key, model: 'custom', customModel: model } }
  return { activeProvider: id, providers, useProxy: ['https://api.openai.com','https://ark.cn-beijing.volces.com','https://dashscope.aliyuncs.com','https://generativelanguage.googleapis.com','https://sub.zhenlabs.cn'].includes(url.origin),
    ...(id === 'gpt' && { gptParams: { ...config.gptParams, endpointMode: 'images_edits' } }),
    ...(id === 'gemini' && { geminiParams: { ...config.geminiParams, endpointMode: 'native' } }) }
}

export function drawRestriction(id: ImageProviderId) {
  return id === 'pixai' || id === 'comfyui' ? `${id === 'pixai' ? 'PixAI 需要角色参考图槽位' : 'ComfyUI 使用角色工作流'}，请在角色合成台生成，或在全局设置选择其他图片模型。` : ''
}
