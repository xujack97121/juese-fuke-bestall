import { randomUUID } from 'node:crypto'
import { shareText, type AdPlatform, type Credentials, type DateRange, type Draft, type MediaPlatform, type Receipt, type ReportRow } from '../../src/leads/model.ts'

export class LeadsError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

type ProviderRow = { date?: unknown; cost?: unknown; view_count?: unknown; valid_click_count?: unknown; dimensions?: Record<string, unknown>; metrics?: Record<string, unknown> }
type PlatformReply = {
  error_code?: unknown; errcode?: unknown; code?: unknown; access_token?: unknown; media_id?: unknown; publish_id?: unknown; idstr?: unknown
  data?: { list?: ProviderRow[]; rows?: ProviderRow[]; page_info?: { total_page?: number } }
}

async function upstream(fetcher: typeof fetch, url: URL | string, init: RequestInit = {}) {
  try {
    const response = await fetcher(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(20000) })
    const data = await response.json() as PlatformReply | null
    const code = data?.error_code ?? data?.errcode ?? data?.code
    if (code !== undefined && code !== 0) {
      const label = /^-?\d{1,16}$/.test(String(code)) ? String(code) : '未知'
      throw new LeadsError(`平台拒绝请求（错误码 ${label}），请核对凭据、接口权限、IP 白名单或内容限制。`, 422)
    }
    if (!response.ok || !data || typeof data !== 'object') throw new Error()
    return data
  } catch (error) {
    if (error instanceof LeadsError) throw error
    throw new LeadsError('未收到有效的平台回执，请检查网络；若为发布操作，请先到平台后台核实，避免重复发布。', 502)
  }
}

function endpoint(base: string, params: Record<string, unknown>) {
  const url = new URL(base)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, typeof value === 'string' ? value : JSON.stringify(value))
  return url
}

function metric(value: unknown) {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '' || !Number.isFinite(Number(value)) || Number(value) < 0) throw new LeadsError('平台返回了无法识别的报表指标。', 502)
  return Number(value)
}

export async function getReport(platform: AdPlatform, config: Credentials, range: DateRange, fetcher = fetch): Promise<ReportRow[]> {
  const tencent = platform === 'tencent'
  const rows: ReportRow[] = []
  for (let page = 1; page <= 32; page++) {
    const url = tencent ? endpoint('https://api.e.qq.com/v3.0/daily_reports/get', {
      access_token: config.secret, account_id: config.account, timestamp: Math.floor(Date.now() / 1000), nonce: randomUUID().replaceAll('-', ''),
      level: 'REPORT_LEVEL_ADVERTISER', date_range: { start_date: range.start, end_date: range.end }, group_by: ['date'],
      fields: ['date', 'cost', 'view_count', 'valid_click_count'], page, page_size: 100,
    }) : endpoint('https://api.oceanengine.com/open_api/v3.0/report/custom/get/', {
      advertiser_id: config.account, data_topic: 'BASIC_DATA', start_time: `${range.start} 00:00:00`, end_time: `${range.end} 23:59:59`,
      dimensions: ['stat_time_day'], metrics: ['stat_cost', 'show_cnt', 'click_cnt'], filters: [], order_by: [{ field: 'stat_cost', type: 'DESC' }], page, page_size: 100,
    })
    const result = await upstream(fetcher, url, tencent ? {} : { headers: { 'Access-Token': config.secret } })
    const list = tencent ? result.data?.list : result.data?.rows
    if (result.code !== 0 || !Array.isArray(list)) throw new LeadsError('平台未返回有效的日报。', 502)
    for (const item of list) {
      const day = String(tencent ? item?.date : item?.dimensions?.stat_time_day).slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < range.start || day > range.end || rows.some(row => row.day === day)) throw new LeadsError('平台返回的账户日报日期异常。', 502)
      rows.push(tencent ? { day, cost: metric(item.cost) / 100, views: metric(item.view_count), clicks: metric(item.valid_click_count) }
        : { day, cost: metric(item.metrics?.stat_cost), views: metric(item.metrics?.show_cnt), clicks: metric(item.metrics?.click_cnt) })
    }
    if (page >= (result.data?.page_info?.total_page ?? 1)) return rows.sort((left, right) => right.day.localeCompare(left.day))
  }
  throw new LeadsError('报表分页超过预期，请缩短查询区间。', 502)
}

const jsonPost = (data: unknown) => ({ method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(data) })
function receiptId(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) throw new LeadsError('平台回执缺少编号，请先在后台核实后再操作。', 502)
  return value
}

export async function publish(platform: MediaPlatform, config: Credentials, draft: Draft, fetcher = fetch): Promise<Receipt> {
  if (platform === 'weibo') {
    const result = await upstream(fetcher, 'https://api.weibo.com/2/statuses/share.json', {
      method: 'POST', body: new URLSearchParams({ access_token: config.secret, status: shareText(draft), rip: config.extra! }),
    })
    return { state: 'published', id: receiptId(result.idstr) }
  }
  const base = 'https://api.weixin.qq.com/cgi-bin/'
  const auth = await upstream(fetcher, base + 'stable_token', jsonPost({ grant_type: 'client_credential', appid: config.account, secret: config.secret }))
  const token = receiptId(auth.access_token)
  const html = draft.text.trim().split(/\r?\n/).map(line => `<p>${line.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') || '<br>'}</p>`).join('')
  const saved = await upstream(fetcher, endpoint(base + 'draft/add', { access_token: token }), jsonPost({ articles: [{
    title: draft.title.trim(), content: html, thumb_media_id: config.extra, content_source_url: draft.url.trim(),
  }] }))
  const result = await upstream(fetcher, endpoint(base + 'freepublish/submit', { access_token: token }), jsonPost({ media_id: receiptId(saved.media_id) }))
  const id = typeof result.publish_id === 'number' && Number.isSafeInteger(result.publish_id) ? String(result.publish_id) : result.publish_id
  return { state: 'submitted', id: receiptId(id) }
}
