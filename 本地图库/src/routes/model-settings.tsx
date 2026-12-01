import { createFileRoute, Link } from '@tanstack/react-router'
import { AudioLines, ImageIcon, Cable, Clapperboard, LockKeyhole, MessageSquareText } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { catalogEndpoint, discoverConnectionModels, modelKinds, protocolLabels, protocols, readConnection, removeConnection, requestEndpoint, saveConnection,
  type ModelConnection, type ModelKind, type Protocol } from '@/services/modelConnections'
import '@/components/layout/model-settings.css'
import { callModelScene, sceneLabels, settingsSearch, type ModelScene } from '@/services/modelScenes'
import { StudioConnectionSettings } from '@/components/studio/StudioConnectionSettings'
import { AppearanceSettings } from '@/components/theme/AppearanceSettings'
import { ModelCatalogPicker } from '@/components/common/ModelCatalogPicker'

export const Route = createFileRoute('/model-settings')({ validateSearch: settingsSearch, staticData: { title: '设置', layout: 'workbench' }, component: ModelSettings })

const models = {
  llm: { title: 'LLM 模型', caption: '文本生成与对话', icon: MessageSquareText, example: 'https://relay.example.com/v1' },
  voice: { title: '声音克隆模型', caption: '参考音频与音色克隆', icon: AudioLines, example: 'https://voice.example.com/api/clone' },
  video: { title: '视频生成模型', caption: '视频生成任务', icon: Clapperboard, example: 'https://video.example.com/api/videos' },
}

function load(kind: ModelKind) {
  try { return { saved: readConnection(kind), error: '' } }
  catch { return { saved: null, error: '无法读取本机配置。请检查存储权限，或清除本项后重新配置。' } }
}
function draftFor(kind: ModelKind, saved: ModelConnection | null): ModelConnection {
  return { protocol: protocols[kind][0], model: '', url: '', ...saved, apiKey: '' }
}
function origin(raw: string) {
  try { return new URL(raw).origin } catch { return '' }
}

function ConnectionForm({ kind, saved, initialError, onSave, active }: {
  kind: ModelKind; saved: ModelConnection | null; initialError: string; onSave: (value: ModelConnection | null) => void; active: boolean
}) {
  const [draft, setDraft] = useState(() => draftFor(kind, saved))
  const [notice, setNotice] = useState(''), [error, setError] = useState('')
  const [testing, setTesting] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [active])
  const meta = models[kind], llm = kind === 'llm'
  const keepKey = !!saved?.apiKey && origin(draft.url) === origin(saved.url)
  const apiKey = draft.apiKey || (keepKey ? saved.apiKey : '')
  const { url, protocol, catalogPath } = draft
  const loadModels = useCallback((signal: AbortSignal) => discoverConnectionModels({ url, protocol, apiKey, catalogPath }, signal), [url, protocol, apiKey, catalogPath])
  const dirty = draft.model !== (saved?.model ?? '') || draft.url !== (saved?.url ?? '') ||
    draft.protocol !== (saved?.protocol ?? protocols[kind][0]) || (catalogPath ?? '') !== (saved?.catalogPath ?? '') || !!draft.apiKey
  let endpoint = '', catalog = ''
  try { endpoint = requestEndpoint(protocol, url); catalog = catalogEndpoint(draft) } catch { catalog = '' }

  function edit(patch: Partial<ModelConnection>) {
    setDraft(current => ({ ...current, ...(patch.model === undefined && { selectedModelIds: undefined }), ...patch,
      ...(patch.url !== undefined && origin(patch.url) !== origin(current.url) ? { apiKey: '', catalogPath: undefined } : {}) }))
    setNotice(''); setError('')
  }
  function persist(value: ModelConnection) {
    const config = saveConnection(kind, value)
    onSave(config); setDraft(draftFor(kind, config)); setError(''); setNotice('配置已保存到本机。')
  }
  function save(event: FormEvent) {
    event.preventDefault()
    try {
      persist(draft)
    } catch (err) { setNotice(''); setError(err instanceof Error && err.name === 'Error' ? err.message : '无法保存，请检查本机存储权限。') }
  }
  function remove() {
    if (!window.confirm(`清除${meta.title}的配置和 API Key？其他模型不受影响。`)) return
    try { removeConnection(kind); onSave(null); setDraft(draftFor(kind, null)); setError(''); setNotice('本项配置已清除。') }
    catch { setError('无法清除，请检查本机存储权限。') }
  }
  async function test() {
    if (!saved || dirty || !llm || testing || !window.confirm(`将向 ${requestEndpoint(saved.protocol, saved.url)} 发送「仅回复 OK」测试请求，服务商可能计费。继续吗？`)) return
    const current = new AbortController()
    controller.current = current
    setTesting(true); setError(''); setNotice('')
    try {
      const signal = AbortSignal.any([current.signal, AbortSignal.timeout(30000)])
      const response = await callModelScene(kind, '仅回复 OK', signal, requestEndpoint(saved.protocol, saved.url))
      if (!response.ok) throw new Error(`测试失败（HTTP ${response.status}），请检查地址、密钥与模型权限。`)
      const data = await response.json().catch(() => null)
      const valid = saved.protocol === 'chat' ? typeof data?.choices?.[0]?.message?.content === 'string' :
        typeof data?.output_text === 'string' || (Array.isArray(data?.output) && data.output.some((item: { content?: { type?: string; text?: string }[] }) =>
          Array.isArray(item?.content) && item.content.some(part => part?.type === 'output_text' && typeof part.text === 'string')))
      if (!valid) throw new Error('接口未返回所选协议的文本结果，请检查调用方式。')
      if (!current.signal.aborted) setNotice('测试成功，模型已返回文本。')
    } catch (err) {
      if (!current.signal.aborted) setError(err instanceof Error && err.name === 'Error' ? err.message : '请求未完成，请检查网络、服务地址、跨域权限或超时。')
    } finally { setTesting(false) }
  }

  return <section className="mc-card" hidden={!active} aria-labelledby={`heading-${kind}`}>
    <div className="mc-card-head"><div><small>API CONNECTION</small><h2 id={`heading-${kind}`}>{meta.title}</h2></div>
      <span className="mc-status" data-configured={!!saved}>{dirty ? '未保存' : saved ? '已配置' : '未配置'}</span></div>
    <form onSubmit={save}><fieldset disabled={testing}>
      <div className="mc-row"><label>调用方式<select value={draft.protocol} onChange={event => edit({ protocol: event.target.value as Protocol })}>
        {protocols[kind].map(protocol => <option key={protocol} value={protocol}>{protocolLabels[protocol]}</option>)}
      </select></label>
      </div>
      <label>服务 URL<input type="url" required value={draft.url} placeholder={meta.example} autoComplete="off" spellCheck={false} onChange={event => edit({ url: event.target.value })} /></label>
      <p className="mc-hint">{llm ? '可填基础地址或完整接口地址。仅填域名时使用 /v1；自定义前缀请包含服务商要求的版本路径。' : '填写服务商的完整接口地址。JSON 用于结构化参数；文件表单用于上传参考素材。'}</p>
      {endpoint && <div className="mc-endpoint"><b>POST</b><code>{endpoint}</code></div>}
      <label>API Key<input type="password" value={draft.apiKey} autoComplete="new-password" spellCheck={false} placeholder={keepKey ? '已保存密钥，留空保留' : '输入该服务的 API Key'} onChange={event => edit({ apiKey: event.target.value })} /></label>
      <p className="mc-hint">使用 Bearer 鉴权。本机免鉴权服务可留空；切换域名或端口需重新填写密钥。</p>
      <details><summary>模型列表接口{catalogPath ? '（自定义）' : '（可选）'}</summary>
        <label>列表路径<input value={catalogPath ?? ''} placeholder="例如 /v1/models" onChange={event => edit({ catalogPath: event.target.value })} /></label>
        {catalog && <p className="mc-endpoint"><b>GET</b><code>{catalog}</code></p>}
      </details>
      {active && <ModelCatalogPicker current={draft.model} selected={draft.selectedModelIds} load={loadModels} disabled={!url.trim()}
        apply={(selectedModelIds, model) => persist({ ...draft, selectedModelIds, model })} />}
      <label>模型 ID<input required value={draft.model} placeholder="从列表应用，或手动填写模型 ID" autoComplete="off" spellCheck={false} onChange={event => edit({ model: event.target.value })} /></label>
      {(initialError || error) && <p role="alert" className="mc-error">{error || initialError}</p>}
      {notice && <p role="status" className="mc-success">{notice}</p>}
      <div className="mc-actions">{(saved || initialError) && <button type="button" className="mc-remove" onClick={remove}>清除配置</button>}
        {llm && saved && !dirty && <button type="button" onClick={test}>{testing ? '正在测试…' : '测试调用'}</button>}
        <button type="submit" className="mc-save">保存配置</button></div>
    </fieldset></form>
  </section>
}

function ModelSettings() {
  const active = Route.useSearch().scene ?? 'llm'
  const sections = { ...models, image: { icon: ImageIcon, caption: '生图、编辑、海报与角色合成' } }
  const [profiles, setProfiles] = useState(() => ({ llm: load('llm'), voice: load('voice'), video: load('video') }))
  return <main className="mc" lang="zh-CN"><div className="mc-wrap">
    <header className="mc-heading"><small>WORKSPACE / SETTINGS</small><h1>设置</h1><p>管理全局外观，按使用场景配置 AI 模型。</p></header>
    <AppearanceSettings />
    <div className="mc-layout"><aside><div className="mc-menu"><div className="mc-menu-heading"><strong><Cable size={16} /> AI 模型配置</strong></div>
      <nav aria-label="模型配置类别">{(Object.keys(sceneLabels) as ModelScene[]).map(kind => { const meta = sections[kind], Icon = meta.icon
        return <Link key={kind} to="/model-settings" search={{ scene: kind }} data-selected={active === kind}><Icon size={19} /><span><strong>{sceneLabels[kind]}</strong><small>{meta.caption}</small></span></Link>
      })}</nav></div></aside>
    <div>{active === 'image' && <StudioConnectionSettings />}
      {modelKinds.map(kind => <ConnectionForm key={kind} kind={kind} active={kind === active} saved={profiles[kind].saved} initialError={profiles[kind].error}
      onSave={saved => setProfiles(current => ({ ...current, [kind]: { saved, error: '' } }))} />)}
      <p className="mc-local"><LockKeyhole size={15} /><span>配置仅保存在当前应用的本机存储，未经加密。保存不会调用模型或产生费用。</span></p></div></div>
  </div></main>
}
