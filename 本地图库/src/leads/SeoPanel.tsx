import { useState } from 'react'
import { ChartNoAxesColumnIncreasing, RefreshCw } from 'lucide-react'
import { adPlatforms, chinaDay, names, rangeError, type AdPlatform, type Connections, type ReportRow } from './model'
import { errorText, leadsRequest } from './api'
import { ChannelSettings, type ChannelChange } from './Connections'

const count = new Intl.NumberFormat('zh-CN')
const money = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' })
export type PanelProps = { connections: Connections; ready: boolean; onChange: ChannelChange }

export function SeoPanel({ connections, ready, onChange }: PanelProps) {
  const [choice, setChoice] = useState<AdPlatform>()
  const platform = choice && connections[choice] ? choice : adPlatforms.find(item => connections[item])
  const [start, setStart] = useState(() => chinaDay(-7)), [end, setEnd] = useState(() => chinaDay(-1))
  const [rows, setRows] = useState<ReportRow[]>(), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const clear = () => { setRows(undefined); setError('') }
  async function sync() {
    clear()
    const issue = rangeError({ start, end })
    if (issue || !platform) { setError(issue || '请选择广告账户。'); return }
    setBusy(true)
    try { setRows(await leadsRequest<ReportRow[]>('report', { platform, start, end })) }
    catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  const totals = rows?.reduce((sum, row) => ({ cost: sum.cost + row.cost, views: sum.views + row.views, clicks: sum.clicks + row.clicks }), { cost: 0, views: 0, clicks: 0 })
  return <section className="ld-card"><div className="ld-card-head"><div><small>AD REPORTING</small><h2>广告投流报表</h2></div>
    <ChannelSettings platforms={adPlatforms} connections={connections} ready={ready} locked={busy || saving} onSaving={setSaving} onChange={(channel, config) => { if (channel === platform) clear(); onChange(channel, config) }} /></div>
    <form onSubmit={event => { event.preventDefault(); void sync() }}><fieldset disabled={busy} className="ld-filters ld-form">
      <label>广告平台<select value={platform || ''} onChange={event => { setChoice(event.target.value as AdPlatform); clear() }}>
        {!platform && <option value="">请先配置账户</option>}{adPlatforms.filter(item => connections[item]).map(item => <option key={item} value={item}>{names[item]}</option>)}
      </select></label><label>开始日期<input type="date" required max={chinaDay()} value={start} onChange={event => { setStart(event.target.value); clear() }} /></label>
      <label>结束日期<input type="date" required min={start} max={chinaDay()} value={end} onChange={event => { setEnd(event.target.value); clear() }} /></label>
      <button type="submit" className="ld-button primary" disabled={!platform || !ready || busy || saving}><RefreshCw size={15} />{busy ? '查询中…' : '查询报表'}</button>
    </fieldset></form>
    {error && <p className="ld-error" role="alert">{error}</p>}
    <div className="ld-stats">{[['投放消耗（元）', totals && money.format(totals.cost)], ['展示次数', totals && count.format(totals.views)], ['点击次数', totals && count.format(totals.clicks)]].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value ?? '—'}</strong></div>)}</div>
    <h3>每日明细</h3><div aria-live="polite">{rows?.length ? <div className="ld-table-wrap"><table><thead><tr><th>日期</th><th>消耗（元）</th><th>展示</th><th>点击</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.day}><td>{row.day}</td><td>{money.format(row.cost)}</td><td>{count.format(row.views)}</td><td>{count.format(row.clicks)}</td></tr>)}
    </tbody></table></div> : <div className="ld-empty"><ChartNoAxesColumnIncreasing size={26} /><strong>{busy ? '正在读取平台日报' : rows ? '所选日期没有投放记录' : '暂无报表数据'}</strong><p>{rows ? '可更换日期重新查询。' : platform ? '选择日期后查询，仅展示平台返回的数据。' : '在渠道配置中添加广告账户，即可查看真实投放数据。'}</p></div>}</div>
    <p className="ld-note ld-bottom">按北京时间查询，单次最多 31 天。腾讯使用有效点击，巨量使用平台点击数。</p>
  </section>
}
