import type { IncomingMessage, ServerResponse } from 'node:http'

const actions = new Set(['/douyin', '/douyin/rising', '/xhs/status', '/xhs/qr', '/xhs/search', '/xhs/topics', '/xhs/topics/config', '/xhs/topics/run'])

export async function handleRadar(req: IncomingMessage, res: ServerResponse, ready?: (action: string) => Promise<void>) {
  const reply = (status: number, body: string) => res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  }).end(body)
  const host = req.headers.host || ''
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '') ||
    (req.headers.origin && req.headers.origin !== `http://${host}`) || req.headers['sec-fetch-site'] === 'cross-site' || req.headers['x-bestall-radar'] !== 'query') {
    return reply(403, JSON.stringify({ error: '仅允许本机工作台查询。' }))
  }
  if (req.method !== 'POST') return reply(405, JSON.stringify({ error: '请求方法不支持。' }))
  const url = new URL(req.url || '/', 'http://localhost')
  const action = url.pathname.slice('/api/radar'.length)
  if (!actions.has(action)) return reply(404, JSON.stringify({ error: '未知功能。' }))
  const target = new URL(action, 'http://127.0.0.1:18061')
  if (action === '/xhs/search') target.searchParams.set('q', url.searchParams.get('q') || '')
  if (action === '/xhs/topics' && url.searchParams.get('date')) target.searchParams.set('date', url.searchParams.get('date')!)
  try {
    let body: Buffer | undefined
    if (action === '/xhs/topics/config') {
      if (!req.headers['content-type']?.startsWith('application/json')) return reply(415, JSON.stringify({ error: '需要 JSON 配置。' }))
      const chunks: Buffer[] = []
      let length = 0
      for await (const chunk of req) {
        length += chunk.length
        if (length > 2048) return reply(413, JSON.stringify({ error: '最多配置 6 个领域。' }))
        chunks.push(chunk)
      }
      body = Buffer.concat(chunks)
    }
    await ready?.(action)
    const upstream = await fetch(target, { method: 'POST', headers: { 'X-Bestall-Radar': 'local' }, body: body?.toString('utf8'), redirect: 'error', signal: AbortSignal.timeout(85000) })
    if (!upstream.headers.get('content-type')?.includes('application/json')) throw new Error('Unexpected service')
    return reply(upstream.status, await upstream.text())
  } catch {
    return reply(503, JSON.stringify({ error: '未连上本机雷达服务。请双击项目根目录的「启动热点雷达.command」，再重试。' }))
  }
}
