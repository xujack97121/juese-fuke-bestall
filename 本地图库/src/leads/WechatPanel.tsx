import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, Globe2, MessageCircle, MessagesSquare, Monitor, Plus, RotateCw, ScanLine, Trash2 } from 'lucide-react'
import './wechat.css'

type Account = { id: string; name: string }
type PageState = 'loading' | 'ready' | 'error'
type Wechat = {
  list(): Promise<{ accounts: Account[]; limit: number }>
  add(name: string): Promise<Account>
  remove(id: string): Promise<void>
  present(id: string, bounds: { x: number; y: number; width: number; height: number }): Promise<void>
  reopen(id: string): Promise<void>
  hide(): void
  onState(listener: (id: string, state: PageState) => void): () => void
}
declare global { interface Window { bestallWechat?: Wechat } }

function reason(error: unknown) {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : '操作未完成，请重试。'
}

function OfficialPage({ bridge, account }: { bridge: Wechat; account: Account }) {
  const viewport = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<PageState>('loading'), [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useLayoutEffect(() => {
    const element = viewport.current!
    let frame = 0, disposed = false
    const off = bridge.onState((id, next) => { if (id === account.id) setState(next) })
    const sync = () => {
      const rect = element.getBoundingClientRect()
      const top = Math.max(0, document.querySelector('.bestall-header')?.getBoundingClientRect().bottom ?? 0, rect.top)
      const left = Math.max(0, rect.left), bottom = Math.min(window.innerHeight, rect.bottom), right = Math.min(window.innerWidth, rect.right)
      void bridge.present(account.id, { x: left, y: top, width: right - left, height: bottom - top }).catch(err => { if (!disposed) setError(reason(err)) })
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(sync) }
    const observer = new ResizeObserver(schedule)
    observer.observe(element); observer.observe(document.body)
    window.addEventListener('scroll', schedule, true); window.addEventListener('resize', schedule)
    sync()
    return () => { disposed = true; cancelAnimationFrame(frame); observer.disconnect(); off(); window.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule); bridge.hide() }
  }, [bridge, account.id, attempt])
  function retry() {
    if (error) { setError(''); setAttempt(value => value + 1) }
    else void bridge.reopen(account.id).catch(err => setError(reason(err)))
  }
  return <div className="wx-viewport" ref={viewport} aria-label={`${account.name}的微信网页`}>
    {(state !== 'ready' || error) && <div className="wx-placeholder" role="status"><Globe2 size={27} />
      <strong>{state === 'error' || error ? '微信页面未能打开' : '正在打开微信网页版…'}</strong>
      {(state === 'error' || error) && <><p>{error || '请检查网络连接，再重新打开官方页面。'}</p><button className="ld-button" onClick={retry}><RotateCw size={15} />重新打开</button></>}
    </div>}
  </div>
}

export function WechatPanel() {
  const bridge = window.bestallWechat
  const [accounts, setAccounts] = useState<Account[]>([]), [limit, setLimit] = useState(0)
  const [selected, select] = useState(''), [mode, setMode] = useState<'select' | 'add' | 'remove'>('select')
  const [name, setName] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false), [attempt, setAttempt] = useState(0)
  const current = accounts.find(account => account.id === selected)
  useEffect(() => {
    if (!bridge) return
    let alive = true
    bridge.list().then(result => { if (alive) { setAccounts(result.accounts); setLimit(result.limit); setReady(true) } }).catch(err => { if (alive) setError(reason(err)) })
    return () => { alive = false }
  }, [bridge, attempt])
  function change(next: typeof mode) { setMode(next); setError(''); setName('') }
  async function add() {
    if (!bridge || !name.trim() || busy) return
    setBusy(true); setError('')
    try { const account = await bridge.add(name.trim()); setAccounts(list => [...list, account]); select(account.id); change('select') }
    catch (err) { setError(reason(err)) } finally { setBusy(false) }
  }
  async function remove() {
    if (!bridge || !current || busy) return
    setBusy(true); setError('')
    try { await bridge.remove(current.id); setAccounts(list => list.filter(account => account.id !== current.id)); select(''); change('select') }
    catch (err) { setError(reason(err)) } finally { setBusy(false) }
  }
  const canAdd = Boolean(bridge && ready && !busy && accounts.length < limit)
  return <section className="ld-card wx-panel" aria-label="微信消息工作台">
    <header className="ld-card-head"><div><small>WECHAT / INBOX</small><h2>微信消息</h2></div><span className="wx-badge"><Monitor size={14} />桌面工作台</span></header>
    <div className="wx-layout"><aside className="wx-rail" aria-label="微信账号列表">
      <div className="wx-rail-head"><strong>我的账号</strong><span>{ready ? `${accounts.length} / ${limit}` : '—'}</span></div>
      <button className="ld-button wx-add" disabled={!canAdd} onClick={() => change('add')}><Plus size={16} />添加账号</button>
      <div className="wx-list">{accounts.map((account, index) => <button key={account.id} disabled={busy} aria-pressed={selected === account.id && mode !== 'add'} onClick={() => { select(account.id); change('select') }}>
        <span className="wx-avatar">{String(index + 1).padStart(2, '0')}</span><span>{account.name}</span><ChevronRight size={14} />
      </button>)}</div>
      <p className="ld-note wx-rail-note">{accounts.length ? '切换账号不会退出其他会话。' : '添加后，账号备注会显示在这里。'}</p>
    </aside><div className="wx-content">
      {!bridge ? <div className="wx-placeholder"><Monitor /><strong>请在 Bestall 桌面版打开</strong><p>浏览器版不提供独立微信会话。请在桌面版进入「获客线索 → 消息」。</p></div>
      : !ready ? <div className="wx-placeholder" role="status"><strong>{error ? '无法读取账号列表' : '正在读取本机账号…'}</strong>{error && <button className="ld-button" onClick={() => { setError(''); setAttempt(value => value + 1) }}>重试</button>}</div>
      : mode === 'add' ? <form className="ld-form wx-form" onSubmit={event => { event.preventDefault(); void add() }}>
        <ScanLine /><h3>添加微信账号</h3><p className="ld-note">先为账号取一个好辨认的备注，再使用对应的手机微信扫码。</p>
        <label>账号备注<input autoFocus maxLength={24} required placeholder="例如：门店客服" value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
        <div className="wx-actions"><button type="submit" disabled={busy || !name.trim()} className="ld-button primary">{busy ? '正在添加…' : '打开扫码登录'}</button><button type="button" className="ld-button" disabled={busy} onClick={() => change('select')}>取消</button></div>
      </form>
      : mode === 'remove' && current ? <div className="wx-placeholder"><Trash2 /><strong>移除「{current.name}」？</strong><p>将清除此账号在本机的登录数据，不影响其他账号，也不会注销微信账号。</p>
        <div className="wx-actions"><button className="ld-button" disabled={busy} onClick={() => change('select')}>取消</button><button className="ld-button wx-danger" disabled={busy} onClick={() => void remove()}>{busy ? '正在清除…' : '确认移除'}</button></div></div>
      : current ? <><div className="wx-session-head"><div><MessageCircle size={16} /><strong>{current.name}</strong></div><button className="ld-button ld-settings-trigger" onClick={() => change('remove')}><Trash2 size={14} />移除账号</button></div><OfficialPage key={current.id} account={current} bridge={bridge} /></>
      : <div className="wx-placeholder"><MessagesSquare size={32} /><strong>{accounts.length ? '请选择一个微信账号' : '添加第一个微信账号'}</strong><p>{accounts.length ? '从账号列表选择备注，即可打开对应的微信页面。' : '每个账号使用独立会话，扫码后可在左侧切换。'}</p>{!accounts.length && <button className="ld-button primary" onClick={() => change('add')}><Plus size={15} />添加第一个账号</button>}</div>}
      {error && <p className="ld-error" role="alert">{error}</p>}
    </div></div>
    <footer className="ld-note wx-foot"><Globe2 size={14} /><span>登录与收发消息均在微信官方网页中完成。若微信提示此账号不能登录网页版，请使用官方客户端。</span></footer>
  </section>
}
