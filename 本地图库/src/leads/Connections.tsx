import { useId, useRef, useState, type FormEvent } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import { errorText, leadsRequest } from './api'
import { fields, info, names, type Connections, type Platform, type PublicConfig } from './model'

export type ChannelChange = (platform: Platform, config: PublicConfig | undefined) => void
type Props = { platforms: readonly Platform[]; connections: Connections; ready: boolean; locked: boolean; onSaving: (saving: boolean) => void; onChange: ChannelChange }

function ConfigForm({ platform, current, disabled, onSaving, onChange }: { platform: Platform; current?: PublicConfig; disabled: boolean; onSaving: Props['onSaving']; onChange: ChannelChange }) {
  const [edits, setEdits] = useState<Partial<Record<'account' | 'extra' | 'secret', string>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const saved = (key: 'account' | 'extra' | 'secret') => key === 'secret' ? '' : current?.[key] ?? ''
  const dirty = fields[platform].some(([key]) => edits[key] !== undefined && edits[key] !== saved(key))
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    await change('configure', values)
  }
  async function change(action: string, values = {}) {
    setBusy(true); onSaving(true); setError(''); setNotice('')
    try {
      const next = await leadsRequest<Connections>(action, { ...values, platform })
      onChange(platform, next[platform]); setEdits({}); setNotice(action === 'remove' ? '配置已移除' : '配置已保存')
    } catch (err) { setError(errorText(err)) } finally { setBusy(false); onSaving(false) }
  }
  return <form className="ld-channel" aria-label={`${names[platform]}配置`} onSubmit={save}>
    <div className="ld-channel-name"><span className={`ld-mark ${platform}`} aria-hidden="true">{{ tencent: 'T', ocean: 'O', wechat: 'W', weibo: '@' }[platform]}</span><strong>{names[platform]}</strong>
      <span className="ld-status" data-on={!!current}>{current ? '已配置' : '未配置'}</span></div>
    <p>{info[platform].help} <a href={info[platform].docs} target="_blank" rel="noreferrer">平台文档 ↗</a></p>
    <fieldset disabled={disabled || busy} className="ld-form">{fields[platform].map(([key, label]) => <label key={key}>{label}
      <input name={key} type={key === 'secret' ? 'password' : 'text'} autoComplete="off" spellCheck={false} maxLength={4096}
        value={edits[key] ?? saved(key)} required={key !== 'secret' || !current}
        onChange={event => { setEdits({ ...edits, [key]: event.target.value }); setNotice(''); setError('') }}
        placeholder={key === 'secret' && current ? '已保存，留空保留原凭据' : `填写${label}`} />
    </label>)}
      {error && <p role="alert" className="ld-error">{error}</p>}
      <div className="ld-actions">{current && <button className="ld-remove" type="button" onClick={() => { if (window.confirm(`移除${names[platform]}的本机配置？`)) void change('remove') }}>移除配置</button>}
        {dirty && <button className="ld-button" type="button" onClick={() => { setEdits({}); setError(''); setNotice('已撤销修改') }}>撤销</button>}
        <button className="ld-button primary" type="submit" disabled={!dirty}>{busy ? '处理中…' : '保存配置'}</button></div>
    </fieldset><p className="ld-feedback" role="status">{notice || (dirty ? '有未保存的修改' : '')}</p></form>
}

export function ChannelSettings({ platforms, connections, ready, locked, onSaving, onChange }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const count = platforms.filter(platform => connections[platform]).length
  return <><button type="button" className="ld-button ld-settings-trigger" aria-haspopup="dialog" disabled={locked} onClick={() => dialog.current?.showModal()}><SlidersHorizontal size={15} aria-hidden="true" />渠道配置</button>
    <dialog ref={dialog} className="ld-card ld-settings-dialog" aria-labelledby={titleId} onCancel={event => { if (locked) event.preventDefault() }}>
    <div className="ld-card-head"><h2 id={titleId}>渠道配置</h2><button type="button" className="ld-button ld-settings-close" aria-label="关闭渠道配置" disabled={locked} onClick={() => dialog.current?.close()}><X size={18} /></button></div>
    <p className="ld-note">{ready ? `已配置 ${count} / ${platforms.length} 个渠道。` : ''}修改后按渠道保存，不会触发查询或发布。</p>
    {platforms.map(platform => <ConfigForm key={platform} platform={platform} current={connections[platform]} disabled={!ready || locked} onSaving={onSaving} onChange={onChange} />)}
  </dialog></>
}
