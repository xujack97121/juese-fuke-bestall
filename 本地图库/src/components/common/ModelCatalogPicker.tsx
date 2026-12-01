import { useLayoutEffect, useRef, useState } from 'react'

type Selection = { checked: string[]; model: string }
type Props = {
  load: (signal: AbortSignal) => Promise<string[]>
  apply: (checked: string[], model: string) => void
  selected?: string[]; current: string; disabled?: boolean; button?: string; empty?: string
  label?: (id: string) => string
}

export function ModelCatalogPicker({ load, apply, selected, current, disabled, button = '获取模型列表', empty = '没有获取到模型。', label }: Props) {
  const [rows, setRows] = useState<string[] | null>(null), [draft, setDraft] = useState<Selection | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const request = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    setRows(null); setDraft(null); setBusy(false); setError(''); setNotice('')
    return () => request.current?.abort()
  }, [load])
  const options = rows ?? selected ?? []
  const checked = draft?.checked ?? (selected ?? [current]).filter(id => options.includes(id))
  const preferred = draft?.model ?? current
  const model = checked.includes(preferred) ? preferred : checked[0] ?? ''

  async function refresh() {
    request.current?.abort()
    const controller = new AbortController(), signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)])
    request.current = controller; setBusy(true); setError(''); setNotice('')
    try {
      const ids = await load(signal)
      signal.throwIfAborted(); setRows([...new Set(ids)]); setDraft(null)
    } catch (err) {
      if (!controller.signal.aborted) setError(signal.aborted ? '获取超时，请重试。' : err instanceof Error && err.name === 'Error' ? err.message : '无法读取模型列表，请检查网络、服务地址和跨域权限。')
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }
  function commit() {
    try { apply(checked, model); setDraft(null); setError(''); setNotice(`已应用，默认模型：${label?.(model) ?? model}`) }
    catch (err) { setNotice(''); setError(err instanceof Error && err.name === 'Error' ? err.message : '无法保存所选模型，请检查本机存储权限。') }
  }
  return <div className="mc-catalog">
    <div><button type="button" disabled={busy || disabled} onClick={refresh}>{busy ? '获取中…' : button}</button></div>
    {rows !== null && !options.length && <p role="status">{empty}当前配置未更改。</p>}
    {!!options.length && <>
      <p>勾选可用模型，并指定此场景默认调用的模型。</p>
      <div className="mc-model-list" role="group" aria-label="可用模型">{options.map(id => <label key={id}>
        <input type="checkbox" checked={checked.includes(id)} disabled={busy} onChange={event => {
          setDraft({ checked: event.target.checked ? [...checked, id] : checked.filter(item => item !== id), model }); setNotice('')
        }} />{label?.(id) ?? id}</label>)}</div>
      {!!checked.length && <label>默认调用模型<select value={model} disabled={busy} onChange={event => { setDraft({ checked, model: event.target.value }); setNotice('') }}>
        {checked.map(id => <option key={id} value={id}>{label?.(id) ?? id}</option>)}</select></label>}
      <div><button type="button" disabled={disabled || busy || !model} onClick={commit}>应用所选模型</button></div>
    </>}
    {error && <p role="alert" className="mc-error">{error}</p>}{notice && <p role="status" className="mc-success">{notice}</p>}
  </div>
}
