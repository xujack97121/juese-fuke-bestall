import { useState } from 'react'
import { Send } from 'lucide-react'
import { ChannelSettings } from './Connections'
import { errorText, leadsRequest } from './api'
import { draftError, mediaPlatforms, names, type Draft, type MediaPlatform, type Receipt } from './model'
import type { PanelProps } from './SeoPanel'

type Outcome = { key: string } & ({ receipt: Receipt; error?: never } | { error: string; receipt?: never })
export function GeoPanel({ connections, ready, onChange }: PanelProps) {
  const [draft, setDraft] = useState<Draft>({ title: '', text: '', url: '' })
  const [selected, setSelected] = useState<MediaPlatform[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [outcomes, setOutcomes] = useState<Partial<Record<MediaPlatform, Outcome>>>({})
  const key = JSON.stringify(draft)
  const targets = selected.filter(platform => connections[platform] && !(outcomes[platform]?.key === key && outcomes[platform]?.receipt))
  function edit(field: keyof Draft, value: string) { setDraft(current => ({ ...current, [field]: value })); setError('') }
  async function send() {
    if (!targets.length || busy) return
    setError('')
    for (const platform of targets) {
      const issue = draftError(platform, draft)
      if (issue) { setError(`${names[platform]}：${issue}`); return }
    }
    if (!window.confirm(`立即将此内容提交到${targets.map(platform => names[platform]).join('、')}？这是实际发布操作。`)) return
    setBusy(true)
    try {
      await Promise.all(targets.map(async platform => {
        let outcome: Outcome
        try { outcome = { key, receipt: await leadsRequest<Receipt>('publish', { platform, ...draft }) } }
        catch (err) { outcome = { key, error: errorText(err) } }
        setOutcomes(current => ({ ...current, [platform]: outcome }))
      }))
    } finally { setBusy(false) }
  }
  return <section className="ld-card"><div className="ld-card-head"><div><small>CONTENT DISTRIBUTION</small><h2>内容发布</h2></div>
    <ChannelSettings platforms={mediaPlatforms} connections={connections} ready={ready} locked={busy || saving} onSaving={setSaving} onChange={(channel, config) => {
      setSelected(current => current.filter(platform => platform !== channel)); setError(''); onChange(channel, config)
      setOutcomes(current => ({ ...current, [channel]: undefined }))
    }} /></div>
    <form onSubmit={event => { event.preventDefault(); void send() }}><fieldset disabled={busy} className="ld-form ld-compose">
      <label>内容标题<input value={draft.title} onChange={event => edit('title', event.target.value)} placeholder="输入标题，公众号必填" maxLength={140} /></label>
      <label>正文<textarea required rows={6} value={draft.text} onChange={event => edit('text', event.target.value)} placeholder="写下要发布的内容…" maxLength={40000} /></label>
      <label>原文链接<input type="url" value={draft.url} onChange={event => edit('url', event.target.value)} placeholder="https://（微博需使用应用绑定的安全域名）" maxLength={2048} /></label>
      <fieldset className="ld-targets"><legend>发布到</legend>{mediaPlatforms.map(platform => <label key={platform}><input type="checkbox" disabled={!connections[platform]} checked={selected.includes(platform) && !!connections[platform]}
        onChange={event => { setSelected(event.target.checked ? [...selected, platform] : selected.filter(item => item !== platform)); setError('') }} />{names[platform]}{!connections[platform] && <small>未配置</small>}</label>)}</fieldset>
      {selected.includes('weibo') && <p className="ld-note">微博将合并标题、正文与链接，合计最多 140 字，不支持 #话题词#。</p>}
      {error && <p role="alert" className="ld-error">{error}</p>}
      <div className="ld-send"><p className="ld-note">仅提交至勾选的渠道，公众号需等待平台处理。</p><button type="submit" className="ld-button primary" disabled={!ready || !targets.length || !draft.text.trim() || busy || saving}><Send size={15} />{busy ? '正在提交…' : '一键发布'}</button></div>
    </fieldset></form>
    <div aria-live="polite">{mediaPlatforms.map(platform => { const result = outcomes[platform]; if (!result || result.key !== key) return null
      return <p key={platform} className={result.receipt ? 'ld-receipt' : 'ld-error'}><strong>{names[platform]} · </strong>{result.receipt ? `${result.receipt.state === 'submitted' ? '已提交（非发布完成）' : '已发布'}，回执 ${result.receipt.id}` : result.error}</p>
    })}</div>
  </section>
}
