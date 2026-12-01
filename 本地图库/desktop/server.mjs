import { createServer } from 'node:http'
import { handleRadar } from '../server/radar/local.ts'
import { desktopRadar } from './radar.mjs'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import httpProxy from 'http-proxy'
import { handleProxy } from '../functions/api/proxy.ts'
import { createLeadsHandler } from '../server/leads/local.ts'

const routes = new Set(['/', '/radar', '/leads', '/ai-images', '/workbench', '/gallery', '/poses', '/costumes', '/portraits', '/studio', '/settings', '/model-settings', '/guide'])
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.json':'application/json', '.css':'text/css', '.woff2':'font/woff2', '.jpg':'image/jpeg', '.png':'image/png', '.webp':'image/webp', '.svg':'image/svg+xml' }

export async function serveDesktop(root, port = 5274) {
  const radar = desktopRadar(path.dirname(root))
  const handleLeads = createLeadsHandler()
  const origin = `http://127.0.0.1:${port}`
  const comfy = new URL(process.env.COMFYUI_URL || 'http://127.0.0.1:8000')
  if (!['127.0.0.1','localhost','[::1]'].includes(comfy.hostname) || !['http:','https:'].includes(comfy.protocol)) throw new Error('桌面代理仅允许本机 ComfyUI 地址')
  const proxy = httpProxy.createProxyServer({ target:comfy.origin, changeOrigin:true, ws:true })
  proxy.on('proxyReq', outgoing => outgoing.removeHeader('origin'))
  proxy.on('proxyReqWs', outgoing => outgoing.removeHeader('origin'))
  const allowed = req => req.headers.host === new URL(origin).host && (!req.headers.origin || req.headers.origin === origin) && req.headers['sec-fetch-site'] !== 'cross-site'
  const backend = createServer(async (req, res) => {
    try {
      if (!allowed(req)) { res.writeHead(403).end(); return }
      const pathname = decodeURIComponent((req.url || '/').split('?')[0]);
      if (!pathname.startsWith('/') || /[\\:\0]/.test(pathname) || pathname.split('/').some(segment => segment === '..' || segment === '.')) { res.writeHead(400).end(); return }
      if (pathname.startsWith('/api/radar/')) { await handleRadar(req, res, radar.ready); return }
      if (pathname.startsWith('/api/leads/')) { await handleLeads(req, res); return }
      if (pathname === '/api/proxy') {
        const method = req.method || 'GET'
        const body = ['POST','PUT','PATCH'].includes(method) ? Readable.toWeb(req) : undefined
        const request = new Request(origin + pathname, { method, headers:req.headers, body, ...(body ? {duplex:'half'} : {}) })
        const upstream = await handleProxy({request, env:{PROXY_ALLOWED_ORIGINS:process.env.PROXY_ALLOWED_ORIGINS}})
        res.writeHead(upstream.status, Object.fromEntries(upstream.headers));
        if (upstream.body) Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res); else res.end()
        return
      }
      if (pathname.startsWith('/comfy/')) {
        req.url = req.url.slice('/comfy'.length)
        proxy.web(req, res, {}, () => { if (!res.headersSent) res.writeHead(502); res.end('ComfyUI 未连接') }); return
      }
      if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405).end(); return }
      const clean = pathname.replace(/\/$/, '') || '/'
      const target = routes.has(clean) ? 'dist/index.html' : pathname.startsWith('/assets/') ? `dist${pathname}` : /^\/(img|thumbs|data)\//.test(pathname) || pathname === '/og-cover.jpg' ? pathname.slice(1) : null
      if (!target) { res.writeHead(404).end(); return }
      const file = path.join(root,target)
      const info = await stat(file)
      if (!info.isFile()) { res.writeHead(404).end(); return }
      res.writeHead(200, {'Content-Type':types[path.extname(file)] || 'application/octet-stream','Content-Length':info.size,'X-Content-Type-Options':'nosniff','Cache-Control':target === 'dist/index.html' ? 'no-store' : 'private, max-age=0'})
      if (req.method === 'HEAD') res.end(); else createReadStream(file).on('error', () => res.destroy()).pipe(res)
    } catch (error) { if (!res.headersSent) res.writeHead(error.code === 'ENOENT' ? 404 : error instanceof URIError ? 400 : 500); res.end() }
  })
  backend.on('upgrade', (req, socket, head) => {
    if (!allowed(req) || !req.url?.startsWith('/comfy/')) { socket.destroy(); return }
    req.url = req.url.slice('/comfy'.length); proxy.ws(req, socket, head, {}, () => socket.destroy())
  })
  await new Promise((resolve, reject) => { backend.once('error', reject); backend.listen(port, '127.0.0.1', resolve) })
  return { origin, close: () => { radar.close(); backend.closeAllConnections(); backend.close() } }
}
