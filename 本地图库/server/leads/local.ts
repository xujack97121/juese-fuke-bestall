import type { IncomingMessage, ServerResponse } from 'node:http'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { isIPv4 } from 'node:net'
import path from 'node:path'
import { adPlatforms, draftError, fields, mediaPlatforms, rangeError, type AdPlatform, type Connections, type Credentials, type MediaPlatform, type Platform } from '../../src/leads/model.ts'
import { getReport, LeadsError, publish } from './providers.ts'

const platforms = [...adPlatforms, ...mediaPlatforms]
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

async function readBody(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new LeadsError('需要 JSON 请求。', 415)
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 128 * 1024) throw new LeadsError('请求内容过大。', 413)
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error()
    return body
  } catch { throw new LeadsError('请求格式有误。') }
}

function configInput(platform: Platform, input: Record<string, unknown>, previous?: Credentials): Credentials {
  const config: Credentials = { secret: '' }
  for (const [key, label] of fields[platform]) {
    const value = input[key]
    if (key === 'secret' && !value && previous) { config.secret = previous.secret; continue }
    if (typeof value !== 'string' || !value.trim() || value.length > 4096 || Array.from(value).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) throw new LeadsError(`请正确填写${label}。`)
    config[key] = value.trim()
  }
  if ((platform === 'tencent' || platform === 'ocean') && !/^\d{1,20}$/.test(config.account!)) throw new LeadsError('广告主 ID 应为数字。')
  if (platform === 'weibo' && !isIPv4(config.extra!)) throw new LeadsError('请填写有效的 IPv4 地址。')
  return config
}

export function createLeadsHandler(dir = process.env.BESTALL_LEADS_DIR || path.join(homedir(), '.bestall', 'leads'), fetcher = fetch) {
  const file = (platform: Platform) => path.join(dir, `${platform}.json`)
  const read = (platform: Platform): Credentials | undefined => existsSync(file(platform)) ? JSON.parse(readFileSync(file(platform), 'utf8')) : undefined
  const list = (): Connections => {
    const connections: Connections = {}
    for (const platform of platforms) {
      const config = read(platform)
      if (config) connections[platform] = { account: config.account, extra: config.extra }
    }
    return connections
  }
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      const host = req.headers.host ?? ''
      if (!loopback.has(req.socket.remoteAddress ?? '') || !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host) ||
        (req.headers.origin && ![`http://${host}`, `https://${host}`].includes(req.headers.origin)) || req.headers['sec-fetch-site'] === 'cross-site' || req.headers['x-bestall-leads'] !== '1') {
        throw new LeadsError('获客接口仅允许本机同源工作台访问。', 403)
      }
      const action = req.url?.split('?')[0]
      if (req.method === 'GET' && action === '/api/leads/connections') { res.end(JSON.stringify(list())); return }
      if (req.method !== 'POST') throw new LeadsError('不支持该请求方式。', 405)
      const input = await readBody(req)
      const platform = input.platform as Platform
      if (!platforms.includes(platform)) throw new LeadsError('不支持该平台。')
      const config = read(platform)
      let result: unknown
      if (action === '/api/leads/configure') {
        const next = configInput(platform, input, config)
        mkdirSync(dir, { mode: 0o700, recursive: true })
        const temp = path.join(dir, `${randomUUID()}.tmp`)
        try { writeFileSync(temp, JSON.stringify(next), { flag: 'wx', mode: 0o600 }); renameSync(temp, file(platform)) }
        finally { rmSync(temp, { force: true }) }
        result = list()
      } else if (action === '/api/leads/remove') {
        rmSync(file(platform), { force: true }); result = list()
      } else if (action === '/api/leads/report' && adPlatforms.includes(platform as AdPlatform)) {
        if (!config) throw new LeadsError('请先配置广告账户。')
        const error = rangeError(input as { start: string; end: string })
        if (error) throw new LeadsError(error)
        result = await getReport(platform as AdPlatform, config, { start: input.start, end: input.end }, fetcher)
      } else if (action === '/api/leads/publish' && mediaPlatforms.includes(platform as MediaPlatform)) {
        if (!config) throw new LeadsError('请先配置发布渠道。')
        const draft = { title: input.title, text: input.text, url: input.url }
        const error = draftError(platform as MediaPlatform, draft)
        if (error) throw new LeadsError(error)
        result = await publish(platform as MediaPlatform, config, draft, fetcher)
      } else throw new LeadsError('未知的获客接口。', 404)
      res.end(JSON.stringify(result))
    } catch (error) {
      res.statusCode = error instanceof LeadsError ? error.status : 500
      res.end(JSON.stringify({ error: error instanceof LeadsError ? error.message : '本机获客服务出错，请检查配置目录和文件权限。' }))
    }
  }
}
