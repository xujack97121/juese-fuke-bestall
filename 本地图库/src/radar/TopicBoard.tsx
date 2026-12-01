import { useEffect, useState } from 'react'

type Topic = { id: string; title: string; author: string; url: string; likes: string | number; score: number | null; fields: string[] }
type Board = { today: string; date: string; dates: string[]; updated: string; fields: string[]; wanted: string[]; missing: string[]; current: string; running: boolean; warning: string; items: Topic[] }

async function request(action: string, signal?: AbortSignal, fields?: string[]): Promise<Board> {
  const response = await fetch(`/api/radar/xhs/topics${action}`, { method: 'POST', signal,
    headers: { 'X-Bestall-Radar': 'query', ...(fields ? { 'Content-Type': 'application/json' } : {}) }, body: fields ? JSON.stringify(fields) : undefined })
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('当前工作台没有选题榜接口，请使用新版雷达服务。')
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || '未能读取选题榜。')
  return data
}

export function TopicBoard({ active, loggedIn }: { active: boolean; loggedIn: boolean }) {
  const [board, setBoard] = useState<Board>(), [date, setDate] = useState(''), [revision, setRevision] = useState(0)
  const [draft, setDraft] = useState<string | null>(null), [working, setWorking] = useState(false)
  const [error, setError] = useState(''), [loadError, setLoadError] = useState(''), [notice, setNotice] = useState('')
  useEffect(() => {
    if (!active || working) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      let delay = 60000
      try {
        const next = await request(date ? `?date=${encodeURIComponent(date)}` : '', controller.signal)
        if (controller.signal.aborted) return
        setBoard(next); setLoadError(''); delay = next.running ? 2500 : 60000
      } catch (reason) {
        if (controller.signal.aborted) return
        setLoadError(reason instanceof Error ? reason.message : '无法连接选题榜。')
      }
      timer = setTimeout(refresh, delay)
    }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [active, working, date, revision])

  const text = draft ?? board?.fields.join('，') ?? ''
  async function update(save: boolean) {
    setError(''); setNotice('')
    const fields = [...new Set(text.split(/[,，、\n]/).map(value => value.trim()).filter(Boolean))]
    if (save && (fields.length > 6 || fields.some(value => Array.from(value).length > 30))) { setError('最多 6 个领域，每个最多 30 字。'); return }
    setWorking(true)
    try {
      const next = await request(save ? '/config' : '/run', undefined, save ? fields : undefined)
      setBoard(next); setDate(''); setLoadError('')
      if (save) { setDraft(null); setNotice(fields.length ? '关注领域已保存' : '已清空关注领域，自动采集已停止') }
    } catch (reason) { setError(reason instanceof Error ? reason.message : '操作失败，请重试。') }
    finally { setWorking(false) }
  }
  const displayed = board && (!date || date === board.date) ? board : undefined
  return <section className="radar-topics" aria-label="每日选题榜"><h2>每日选题榜</h2>
    <p className="radar-meta">按关注领域搜索笔记，跨领域去重后按累计点赞取前 30。不是小红书官方热搜，也不限当天发布的笔记。</p>
    <form className="radar-controls" onSubmit={event => { event.preventDefault(); void update(true) }}>
      <label htmlFor="radar-fields">关注领域</label><input id="radar-fields" value={text} placeholder="如：通勤穿搭，咖啡探店（用逗号分隔）" disabled={!board || working} onChange={event => { setDraft(event.target.value); setError(''); setNotice('') }} />
      <button disabled={!board || working || board.running || draft === null}>保存领域</button>
    </form><p className="radar-meta">最多 6 个领域，可随时修改；清空并保存即停用。雷达运行且账号已登录时，每天北京时间 09:00 采集，晚启动会补采当天。</p>
    {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}{loadError && <p role="alert">{loadError} <button onClick={() => setRevision(value => value + 1)}>重试</button></p>}
    {board && <div className="radar-controls"><label>榜单日期 <select value={date} onChange={event => setDate(event.target.value)}>
      <option value="">今天 · {board.today}</option>{board.dates.filter(day => day !== board.today).map(day => <option key={day}>{day}</option>)}
    </select></label><button className="radar-secondary" disabled={working || board.running || !loggedIn || !board.fields.length || (!date && !board.missing.length)} onClick={() => void update(false)}>生成今日榜</button></div>}
    {board?.running && <p role="status">{board.current ? `正在采集：${board.current}` : '正在检查账号并准备采集…'}</p>}
    {displayed && <>{displayed.warning && <p role="alert">{displayed.warning}</p>}
      {displayed.wanted.length > 0 && <p className="radar-meta">领域：{displayed.wanted.join('、')} · 已采集 {displayed.wanted.length - displayed.missing.length}/{displayed.wanted.length}
        {displayed.updated && ` · 最近采集 ${new Date(displayed.updated).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京时间）`}</p>}
      {displayed.items.length ? <ol className="radar-list">{displayed.items.map((item, index) => <li key={item.id}><span className="radar-rank">{String(index + 1).padStart(2, '0')}</span><div>
        <a href={item.url} target="_blank" rel="noreferrer">{item.title}</a><p className="radar-meta">{item.fields.join(' · ')} · {item.author || '未提供作者'} · 点赞 {item.score === null ? '未提供' : item.likes}</p></div></li>)}</ol>
        : <p>{!displayed.wanted.length ? '保存你关注的领域后生成专属榜单。' : displayed.missing.length ? (loggedIn ? '尚未取得笔记，可等待定时采集或手动生成。' : '请先登录小红书，再生成今日榜。') : '本次搜索未找到匹配笔记。'}</p>}
    </>}
  </section>
}
