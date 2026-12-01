export const adPlatforms = ['tencent', 'ocean'] as const
export const mediaPlatforms = ['wechat', 'weibo'] as const
export type AdPlatform = typeof adPlatforms[number]
export type MediaPlatform = typeof mediaPlatforms[number]
export type Platform = AdPlatform | MediaPlatform

export const names: Record<Platform, string> = { tencent: '腾讯广告', ocean: '巨量引擎', wechat: '微信公众号', weibo: '微博' }
export const info: Record<Platform, { detail: string; help: string; docs: string }> = {
  tencent: { detail: '账户日报 · Marketing API', help: '填写已获该广告主报表读取权限的 OAuth 令牌。', docs: 'https://developers.e.qq.com/' },
  ocean: { detail: '基础报表 · Marketing API', help: '填写广告主 ID，以及具有基础报表查询权限的 OAuth 令牌。', docs: 'https://open.oceanengine.com/' },
  wechat: { detail: '图文发布 · 公众号平台', help: '需要草稿和发布权限、IP 白名单，以及本公众号永久图片素材的封面 media_id。', docs: 'https://developers.weixin.qq.com/doc/offiaccount/Publish/Publish.html' },
  weibo: { detail: '链接分享 · 微博开放平台', help: '需要用户授权的分享令牌、操作用户真实公网 IPv4，以及应用绑定安全域名下的原文链接。', docs: 'https://open.weibo.com/wiki/2/statuses/share' },
}

export const fields = {
  tencent: [['account', '广告主 ID'], ['secret', 'Access Token']],
  ocean: [['account', '广告主 ID'], ['secret', 'Access Token']],
  wechat: [['account', 'AppID'], ['secret', 'AppSecret'], ['extra', '封面素材 media_id']],
  weibo: [['extra', '操作用户真实公网 IPv4'], ['secret', 'Access Token']],
} as const

export type PublicConfig = { account?: string; extra?: string }
export type Connections = Partial<Record<Platform, PublicConfig>>
export type Credentials = PublicConfig & { secret: string }
export type DateRange = { start: string; end: string }
export type ReportRow = { day: string; cost: number; views: number; clicks: number }
export type Draft = { title: string; text: string; url: string }
export type Receipt = { state: 'submitted' | 'published'; id: string }

export function chinaDay(offset = 0, now = Date.now()) {
  return new Date(now + (8 + offset * 24) * 3600000).toISOString().slice(0, 10)
}

export function rangeError({ start, end }: DateRange) {
  const day = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value)
  if (!day(start) || !day(end) || end < start || end > chinaDay()) return '请选择有效日期，结束日期不能早于开始日期或晚于今天。'
  if (Date.parse(end) - Date.parse(start) > 30 * 86400000) return '每次最多查询 31 天。'
}

export function shareText(draft: Draft) {
  return [draft.title, draft.text, draft.url].map(value => value.trim()).filter(Boolean).join('\n')
}

export function draftError(platform: MediaPlatform, draft: Draft) {
  if (![draft.title, draft.text, draft.url].every(value => typeof value === 'string')) return '内容格式有误。'
  if (!draft.text.trim()) return '请先填写正文。'
  if (draft.url.trim() || platform === 'weibo') {
    try {
      const url = new URL(draft.url.trim())
      if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw new Error()
    } catch { return '请填写完整的 http(s) 原文链接。' }
  }
  if (platform === 'weibo') {
    if (Array.from(shareText(draft)).length > 140) return '微博分享限 140 字（本工具按标题、正文和链接合计）。'
    if (/#([^#\n]+)#/.test(shareText(draft))) return '微博分享接口不支持 #话题词#。'
  } else {
    if (!draft.title.trim() || Array.from(draft.title.trim()).length > 32) return '公众号标题须为 1–32 字。'
    if (Array.from(draft.text).length > 20000) return '公众号正文不可超过 20000 字。'
  }
}
