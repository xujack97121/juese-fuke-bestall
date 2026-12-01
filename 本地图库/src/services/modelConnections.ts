export const modelKinds = ['llm', 'voice', 'video'] as const
export type ModelKind = typeof modelKinds[number]
export type Protocol = 'responses' | 'chat' | 'json' | 'multipart'
export type ModelConnection = { protocol: Protocol; url: string; model: string; apiKey: string; selectedModelIds?: string[]; catalogPath?: string }

export const protocols: Record<ModelKind, readonly Protocol[]> = {
  llm: ['responses', 'chat'], voice: ['multipart', 'json'], video: ['json', 'multipart'],
}
export const protocolLabels: Record<Protocol, string> = {
  responses: 'Responses（支持中转站）', chat: 'Chat Completions',
  json: 'HTTP POST · JSON', multipart: 'HTTP POST · 文件表单',
}

const paths = { responses: '/responses', chat: '/chat/completions' } as const
const localHosts = ['localhost', '127.0.0.1', '[::1]']

export function requestEndpoint(protocol: Protocol, raw: string) {
  let url: URL
  try { url = new URL(raw.trim()) } catch { throw new Error('请填写完整的服务 URL。') }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localHosts.includes(url.hostname))) {
    throw new Error('远程服务必须使用 HTTPS；本机服务可使用 HTTP。')
  }
  if (url.username || url.password || /[?#\\]/.test(raw)) throw new Error('请使用不含凭据、查询参数或片段的 URL。')
  if (protocol === 'responses' || protocol === 'chat') {
    const path = url.pathname.replace(/\/+$/, '')
    const suffix = paths[protocol]
    if (Object.values(paths).some(other => other !== suffix && path.endsWith(other))) throw new Error('URL 的接口路径与所选调用方式不一致。')
    url.pathname = path.endsWith(suffix) ? path : (path || '/v1') + suffix
  } else if (url.pathname === '/') throw new Error('请填写服务商提供的完整接口路径，而不只是域名。')
  return url.href
}

function checkedKey(endpoint: URL, raw: string) {
  const apiKey = raw.trim()
  if (!apiKey && !localHosts.includes(endpoint.hostname)) throw new Error('请填写该服务的 API Key。')
  if (apiKey && !/^[\x21-\x7e]+$/.test(apiKey)) throw new Error('API Key 含空格或无效字符，请重新粘贴。')
  return apiKey
}

type CatalogConnection = Pick<ModelConnection, 'url' | 'protocol' | 'apiKey' | 'catalogPath'>
export function catalogEndpoint(input: Omit<CatalogConnection, 'apiKey'>) {
  const endpoint = new URL(requestEndpoint(input.protocol, input.url))
  const override = input.catalogPath?.trim()
  if (override) {
    if (!/^\/(?!\/)/.test(override) || /[?#\\\s\u0000-\u001f]/.test(override)) throw new Error('模型列表路径必须是同一服务下以 / 开头的路径，不含查询参数。')
    endpoint.pathname = override
  } else {
    const path = endpoint.pathname.replace(/\/+$/, '')
    const version = path.match(/^(.*\/v\d+(?:beta\d*)?)(?:\/|$)/)
    endpoint.pathname = (input.protocol === 'chat' || input.protocol === 'responses' ? path.slice(0, -paths[input.protocol].length) : version?.[1] ?? path.slice(0, path.lastIndexOf('/'))) + '/models'
  }
  return endpoint.href
}

export async function discoverConnectionModels(input: CatalogConnection, signal: AbortSignal) {
  const target = new URL(catalogEndpoint(input)), key = checkedKey(target, input.apiKey)
  const response = await fetch(target, { method: 'GET', headers: key ? { Authorization: `Bearer ${key}` } : {}, signal,
    redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
  if (!response.ok) throw new Error(`获取模型列表失败（HTTP ${response.status}）。请检查密钥、列表路径及模型读取权限。`)
  const json = await response.json().catch(() => null)
  const rows: unknown = Array.isArray(json) ? json : json?.data ?? json?.models
  if (!Array.isArray(rows)) throw new Error('接口未返回模型列表。请核对列表路径，或手动填写模型 ID。')
  const ids = rows.map(row => typeof row === 'string' ? row : row?.id ?? row?.name)
  return [...new Set<string>(ids.filter((id): id is string => typeof id === 'string' && !!id.trim()).map(id => id.trim()))]
}

export function validateConnection(kind: ModelKind, input: ModelConnection): ModelConnection {
  if (!protocols[kind].includes(input.protocol)) throw new Error('请选择此模型支持的调用方式。')
  const endpoint = new URL(requestEndpoint(input.protocol, input.url))
  const model = input.model.trim(), apiKey = checkedKey(endpoint, input.apiKey)
  if (!model) throw new Error('请填写模型 ID。')
  const catalogPath = input.catalogPath?.trim()
  if (catalogPath) catalogEndpoint(input)
  const ids = Array.isArray(input.selectedModelIds) ? input.selectedModelIds.filter(id => typeof id === 'string' && !!id.trim()) : []
  return { protocol: input.protocol, url: input.url.trim(), model, apiKey, ...(catalogPath && { catalogPath }),
    ...(ids.length && { selectedModelIds: [...new Set([...ids, model])] }) }
}

const storageKey = (kind: ModelKind) => `bestall.model-connections.v1.${kind}`

export function readConnection(kind: ModelKind, storage: Storage = localStorage): ModelConnection | null {
  const raw = storage.getItem(storageKey(kind))
  if (raw === null) return null
  try { return validateConnection(kind, JSON.parse(raw)) }
  catch { throw new Error('本机配置无法读取，请清除后重新填写。') }
}

export function saveConnection(kind: ModelKind, draft: ModelConnection, storage: Storage = localStorage) {
  const previous = readConnection(kind, storage)
  const endpoint = new URL(requestEndpoint(draft.protocol, draft.url))
  const keepKey = previous && new URL(previous.url).origin === endpoint.origin
  const config = validateConnection(kind, { ...draft, apiKey: draft.apiKey || (keepKey ? previous.apiKey : '') })
  storage.setItem(storageKey(kind), JSON.stringify(config))
  return config
}

export function removeConnection(kind: ModelKind, storage: Storage = localStorage) {
  storage.removeItem(storageKey(kind))
}

export function modelRequest(kind: ModelKind, input: ModelConnection, payload: string | Record<string, unknown> | FormData, signal?: AbortSignal) {
  const config = validateConnection(kind, input)
  const headers = new Headers()
  if (config.apiKey) headers.set('Authorization', `Bearer ${config.apiKey}`)
  let body: string | FormData
  if (config.protocol === 'multipart') {
    if (!(payload instanceof FormData)) throw new Error('文件表单接口需要 FormData。')
    const form = new FormData()
    payload.forEach((value, key) => form.append(key, value))
    form.set('model', config.model)
    body = form
  } else {
    headers.set('Content-Type', 'application/json')
    if (config.protocol === 'json') {
      if (!payload || typeof payload !== 'object' || payload instanceof FormData) throw new Error('JSON 接口需要对象参数。')
      body = JSON.stringify({ ...payload, model: config.model })
    } else {
      if (typeof payload !== 'string') throw new Error('LLM 接口需要文本输入。')
      body = JSON.stringify(config.protocol === 'responses'
        ? { model: config.model, input: payload }
        : { model: config.model, messages: [{ role: 'user', content: payload }] })
    }
  }
  return new Request(requestEndpoint(config.protocol, config.url), { method: 'POST', headers, body, signal,
    redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
}
