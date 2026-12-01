import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { TopicBoard } from './TopicBoard'

type Hot = { title: string; rank: number; delta: number | null; url: string; covers?: string[] }
type Board = { items: Hot[]; checkedAt: string; warning: string; provider: string; sourceCached: boolean }
type Note = { id: string; title: string; author: string; likes: string; url: string }
type Login = { loggedIn: boolean; image: string }
type Account = { phase: 'checking' | 'signedOut' | 'connected' | 'requestQr' | 'timeout' } | { phase: 'waiting'; image: string; deadline: number } | { phase: 'failed'; reason: string }
const pollDelay = 3000
const pollingWindow = 4 * 60_000

async function query<T>(action: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/radar/${action}`, { method: 'POST', headers: { 'X-Bestall-Radar': 'query' }, signal })
  if (!response.headers.get('Content-Type')?.includes('application/json')) throw new Error('当前工作台未连接雷达接口，请使用最新版的本机启动器。')
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || '查询失败，请重试。')
  return data
}
function message(error: unknown) { return error instanceof Error ? error.message : '查询失败，请重试。' }

function HotCover({ urls }: { urls?: string[] }) {
  const [index, setIndex] = useState(0)
  const src = urls?.[index]
  return <span className="radar-cover">{src
    ? <img src={src} alt="" width={76} height={54} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setIndex(index + 1)}/>
    : <span>暂无封面</span>}</span>
}

export function DouyinBoard() {
  const [rising, setRising] = useState(false)
  return <article aria-label="抖音热点榜">
    <div className="radar-board-switch" role="group" aria-label="抖音榜单">
      <button aria-pressed={!rising} onClick={() => setRising(false)}>热点总榜</button>
      <button aria-pressed={rising} onClick={() => setRising(true)}>热度飙升榜</button>
    </div>
    <DouyinList key={rising ? 'rising' : 'hot'} rising={rising}/>
  </article>
}

function DouyinList({ rising }: { rising: boolean }) {
  const [board, setBoard] = useState<Board>(), [error, setError] = useState(''), [busy, setBusy] = useState(true)
  const [revision, setRevision] = useState(0), [filter, setFilter] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setBusy(true); setError('')
    query<Board>(rising ? 'douyin/rising' : 'douyin', controller.signal).then(value => { if (!controller.signal.aborted) setBoard(value) }).catch(reason => { if (!controller.signal.aborted) setError(message(reason)) }).finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [revision, rising])
  const rows = board?.items.filter(row => row.title.includes(filter.trim())) || []
  return <>
    <div className="radar-controls"><input aria-label="筛选抖音话题" placeholder="筛选榜内话题，如：穿搭" value={filter} onChange={event => setFilter(event.target.value)} /><button disabled={busy} onClick={() => setRevision(value => value + 1)}><RefreshCw size={15}/>{busy ? '读取中…' : '刷新榜单'}</button></div>
    {error && <p role="alert">{error}{board ? ' 以下为上次快照。' : ''}</p>}{board?.warning && <p role="alert">{board.warning} 以下为上次快照。</p>}
    {board && <><p className="radar-meta">{board.provider}{board.sourceCached ? ' · 上游缓存' : ''} · 采集于 {new Date(board.checkedAt).toLocaleString('zh-CN', { hour12: false })} · 共 {board.items.length} 条 · 本机缓存 5 分钟</p>
    {rows.length ? <ol className="radar-list radar-hot-list">{rows.map(row => <li key={row.url || row.title}>
      <span className="radar-rank">{String(row.rank).padStart(2, '0')}</span>
      <HotCover key={row.covers?.join('|')} urls={row.covers}/>
      {row.url ? <a href={row.url} target="_blank" rel="noreferrer">{row.title}</a> : <span>{row.title}</span>}
      {!rising && <span className="radar-delta" title="相对上次同源快照">{row.delta === null ? '—' : row.delta > 0 ? `↑ ${row.delta}` : row.delta < 0 ? `↓ ${-row.delta}` : '持平'}</span>}
    </li>)}</ol> : <p>{rising && !board.items.length ? '抖音当前没有上升热点。' : '当前榜单没有匹配的话题。'}</p>}</>}
  </>
}

export function NotesSearch({ active }: { active: boolean }) {
  const [account, setAccount] = useState<Account>({ phase: 'checking' }), [retrying, setRetrying] = useState(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [keyword, setKeyword] = useState(''), [notes, setNotes] = useState<Note[]>(), [searched, setSearched] = useState('')
  const phase = account.phase, login = phase === 'connected'
  useEffect(() => {
    if (!active || (account.phase !== 'checking' && account.phase !== 'requestQr' && account.phase !== 'waiting')) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const waiting = account.phase === 'waiting' ? account : null
    const requestQr = account.phase === 'requestQr'
    setRetrying(false)
    async function check() {
      let delay = pollDelay
      try {
        const data = await query<Login>(requestQr ? 'xhs/qr' : 'xhs/status', controller.signal)
        if (controller.signal.aborted) return
        if (data.loggedIn === true) { setAccount({ phase: 'connected' }); return }
        if (requestQr) { setAccount({ phase: 'waiting', image: data.image, deadline: Date.now() + pollingWindow }); return }
        setNotes(undefined); setRetrying(false)
        if (!waiting) { setAccount({ phase: 'signedOut' }); return }
      } catch (reason) {
        if (controller.signal.aborted) return
        if (!waiting) { setAccount({ phase: 'failed', reason: message(reason) }); return }
        setRetrying(true); delay = 2 * pollDelay
      }
      if (waiting) {
        const remaining = waiting.deadline - Date.now()
        if (remaining <= 0) setAccount({ phase: 'timeout' })
        else timer = setTimeout(check, Math.min(delay, remaining))
      }
    }
    timer = setTimeout(check, waiting ? Math.max(0, Math.min(pollDelay, waiting.deadline - Date.now())) : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [account, active])
  async function search() {
    setBusy(true); setError(''); setNotes(undefined)
    try {
      const data = await query<{ items: Note[] }>('xhs/search?q=' + encodeURIComponent(keyword.trim()))
      setNotes(data.items); setSearched(keyword.trim())
    } catch (reason) { setError(message(reason)) } finally { setBusy(false) }
  }
  return <article aria-label="小红书笔记搜索">
    <div className="radar-account"><strong role="status">{login ? '账号已连接' : phase === 'waiting' ? '等待扫码确认' : phase === 'checking' ? '正在检查登录状态…' : phase === 'timeout' ? '自动检测已结束' : phase === 'failed' ? '暂未确认登录状态' : '尚未登录'}</strong><div className="radar-controls">
      {!login && <button disabled={phase === 'requestQr'} onClick={() => setAccount({ phase: 'requestQr' })}>{phase === 'requestQr' ? '获取中…' : phase === 'waiting' ? '更换二维码' : '获取登录二维码'}</button>}
      {phase !== 'waiting' && <button className="radar-secondary" disabled={busy || phase === 'checking' || phase === 'requestQr'} onClick={() => setAccount({ phase: 'checking' })}>{phase === 'checking' ? '检查中…' : '检查登录状态'}</button>}</div>
      {account.phase === 'waiting' && <div className="radar-qr"><img src={account.image} alt="小红书登录二维码" width={152} height={152}/><p aria-live="polite">{retrying ? '暂时未能读取登录状态，正在自动重试…' : '用小红书 App 扫码并确认，页面会自动识别登录状态。'}</p></div>}
      {phase === 'timeout' && <p>如果已在手机上确认，可检查登录状态；如未扫码，请获取新二维码。</p>}
      {account.phase === 'failed' && <p role="alert">{account.reason}</p>}
    </div>
    <form className="radar-controls" onSubmit={event => { event.preventDefault(); if (login && !busy && keyword.trim()) void search() }}><input value={keyword} onChange={event => setKeyword(event.target.value)} maxLength={80} aria-label="笔记关键词" placeholder="输入笔记关键词，如：冬季穿搭"/><button disabled={!login || busy || !keyword.trim()}>{busy ? '搜索中…' : '搜索笔记'}</button></form>
    {error && <p role="alert">{error}</p>}{notes && <><p className="radar-meta">「{searched}」找到 {notes.length} 条笔记</p><ul className="radar-list">{notes.map(note => <li key={note.id}><div><a href={note.url} target="_blank" rel="noreferrer">{note.title}</a><p className="radar-meta">{note.author || '作者未提供'} · 点赞 {note.likes || '未提供'}</p></div></li>)}</ul></>}
    <TopicBoard active={active} loggedIn={login} />
  </article>
}
