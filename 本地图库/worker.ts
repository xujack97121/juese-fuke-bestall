import { handleProxy, type ProxyEnv } from './functions/api/proxy'

export interface Env extends ProxyEnv {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/radar/')) return Response.json({ error: '热点雷达仅在本地工作台提供，请打开本机版本。' }, { status: 503 })
    if (url.pathname.startsWith('/api/leads/')) {
      return Response.json({ error: '获客接口仅在本地工作台和桌面版提供。' }, { status: 503 })
    }

    // Handle /api/proxy CORS forwarding for DashScope (Qwen) & Volcengine Ark (Doubao)
    if (url.pathname === '/api/proxy') {
      if (request.method === 'POST' || request.method === 'GET') {
        return handleProxy({ request, env })
      }
      return new Response(JSON.stringify({ error: { message: 'Method Not Allowed' } }), {
        status: 405,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    }

    // Fallback to static assets binding
    return env.ASSETS.fetch(request)
  },
}
