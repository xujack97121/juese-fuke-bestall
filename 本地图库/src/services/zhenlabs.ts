import type { ProviderEndpointConfig } from '../types/gallery'
import { dataUrlToBlob } from '../lib/dataUrlToBlob'

export const RELAY_BASE = 'https://sub.zhenlabs.cn/v1'

export function relayOrigin(base: string) {
  try {
    const url = new URL(base.trim())
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash ? url.origin : ''
  } catch { return '' }
}

async function requestRelay(base: string, path: 'models' | 'responses' | 'images/edits' | 'images/generations', key: string, proxy: boolean, payload?: object, signal?: AbortSignal) {
  const origin = relayOrigin(base)
  if (!origin) throw new Error('请填写有效的 HTTPS Base URL（不含密钥、查询参数或片段）')
  const prefix = new URL(base.trim()).pathname.replace(/\/+$/, '') || '/v1'
  const target = `${origin}${prefix}/${path}`
  const headers = new Headers({ authorization: `Bearer ${key.trim()}` })
  if (origin === new URL(RELAY_BASE).origin) headers.set('x-openai-actor-authorization', 'local-image-extension')
  if (proxy) headers.set('x-target-url', target)
  const isForm = payload instanceof FormData
  if (payload && !isForm) headers.set('content-type', 'application/json')
  const response = await fetch(proxy ? '/api/proxy' : target, {
    method: payload ? 'POST' : 'GET', headers, body: isForm ? payload : payload && JSON.stringify(payload), redirect: 'error', cache: 'no-store', signal,
  })
  if (!response.ok) {
    const raw = await response.text()
    let error
    try { error = JSON.parse(raw) } catch { /* Plain-text upstream error. */ }
    if (proxy && error?.error?.message === 'Target origin not allowed') throw new Error('该地址不在代理白名单中，请关闭代理直连，或将其加入代理白名单。')
    const fields = [error?.error?.message, error?.message, error?.detail, error?.error, error?.error?.code, error?.code].filter((value): value is string => typeof value === 'string' && !!value.trim())
    let detail = [...new Set(fields)].join(' · ') || (!error && !/^\s*</.test(raw) ? raw : '') || response.statusText
    if (key.trim()) detail = detail.replaceAll(key.trim(), '[已隐藏]')
    detail = detail.replace(/\bBearer\s+[^\s"',]+|\bsk-[\w.-]+|data:image\/[^\s"']+/gi, '[已隐藏]').replace(/\s+/g, ' ').trim().slice(0, 350)
    throw new Error(`[中转站] HTTP ${response.status} /${path}: ${detail}`)
  }
  return response.json()
}

function imageModelId(entry: any): string | undefined {
  const id = typeof entry === 'string' ? entry : entry?.id
  if (typeof id !== 'string' || !id.trim() || id.length >= 256 || id === 'custom') return
  const output = entry?.architecture?.output_modalities ?? entry?.output_modalities ?? entry?.modalities?.output
  if (Array.isArray(output)) return output.includes('image') ? id : undefined
  const kind = entry?.type ?? entry?.model_type
  if (entry?.capabilities?.image_generation === true || ['image', 'image_generation', 'text-to-image', 'image-to-image'].includes(kind)) return id
  if (entry?.capabilities?.image_generation === false) return
  const name = id.split('/').pop() || ''
  return /^(?:gpt-image|chatgpt-image|dall-e|imagen|seedream|qwen-image|z-image|flux|stable-diffusion|sdxl|wan[\d.]+-image)(?:[.:-]|$)/i.test(name) || /^(?:doubao-(?:seedream|seededit)-|gemini-[\w.-]*-image(?:-|$))/i.test(name) ? id : undefined
}

export function imageModelIds(entries: unknown): string[] {
  return Array.isArray(entries) ? [...new Set(entries.map(imageModelId).filter((id): id is string => !!id))] : []
}

export async function discoverRelayModels(base: string, key: string, proxy: boolean, signal?: AbortSignal): Promise<string[]> {
  const catalog = await requestRelay(base, 'models', key, proxy, undefined, signal)
  if (!Array.isArray(catalog?.data)) throw new Error('中转站返回的模型目录格式无效')
  return imageModelIds(catalog.data)
}

export function withRelayCatalog(config: ProviderEndpointConfig, ids?: string[]): ProviderEndpointConfig {
  const selected = config.model === 'custom' ? config.customModel : config.model
  return { ...config, catalogModels: undefined, imageModelIds: ids, model: ids?.includes(selected) ? selected : ids?.[0] || '', customModel: '' }
}

export function relayModelOptions(ids: string[] = []) {
  return ids.map(id => ({ value: id, label: id }))
}

export async function generateRelayImage(base: string, key: string, proxy: boolean, model: string, images: string[], prompt: string, signal?: AbortSignal) {
  if (/^(?:gpt-image|chatgpt-image)(?:[-.:]|$)/i.test(model.split('/').pop() || '')) {
    const form = new FormData()
    form.set('model', model)
    form.set('prompt', prompt)
    images.forEach((source, index) => {
      const blob = dataUrlToBlob(source)
      const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[blob.type]
      if (!extension) throw new Error(`参考图 ${index + 1} 格式不受支持，请使用 PNG、JPEG 或 WebP。`)
      form.append(images.length === 1 ? 'image' : 'image[]', blob, `ref_${index + 1}.${extension}`)
    })
    const path = images.length ? 'images/edits' : 'images/generations'
    const result = await requestRelay(base, path, key, proxy, images.length ? form : { model, prompt, n: 1 }, signal)
    const image = result?.data?.[0]
    if (typeof image?.b64_json === 'string' && image.b64_json) return `data:image/png;base64,${image.b64_json}`
    if (typeof image?.url === 'string' && /^https:\/\//i.test(image.url)) return image.url
    throw new Error(`中转站的 /${path} 未返回图片，请确认该站支持所选模型。`)
  }
  const result = await requestRelay(base, 'responses', key, proxy, {
    model, store: false,
    input: [{ role: 'user', content: [...images.map(image_url => ({ type: 'input_image', image_url })), { type: 'input_text', text: prompt }] }],
    tools: [{ type: 'web_search', external_web_access: true }, { type: 'image_generation', output_format: 'png' }],
    tool_choice: { type: 'image_generation' },
  }, signal)
  const image = Array.isArray(result.output) && result.output.find((item: {type: string; result?: string}) => item?.type === 'image_generation_call' && typeof item.result === 'string' && item.result.length)
  if (!image) throw new Error('中转站未返回生成图片，请确认模型已开放 image_generation。')
  return `data:image/png;base64,${image.result}`
}
