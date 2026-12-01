import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export function desktopRadar(resources) {
  const runtime = process.env.RADAR_HOME || path.join(homedir(), '动作复刻', '.radar-runtime')
  const children = new Map(), starting = new Map()
  let closed = false

  async function healthy(name) {
    try {
      const adapter = name === 'adapter'
      const url = `http://127.0.0.1:${adapter ? '18061' : '18060'}/health`
      const response = await fetch(url, { method: adapter ? 'POST' : 'GET', headers: adapter ? { 'X-Bestall-Radar': 'local' } : {}, redirect: 'error', signal: AbortSignal.timeout(700) })
      const data = await response.json()
      return response.ok && (adapter ? data.service === 'bestall-radar' : data.data?.service === 'xiaohongshu-mcp')
    } catch { return false }
  }
  async function start(name) {
    if (await healthy(name)) return
    const adapter = name === 'adapter'
    const env = adapter ? { ...process.env, RADAR_HOME: runtime } : { ...process.env, HOME: path.join(runtime, 'home'), AUTH_TOKEN: (await readFile(path.join(runtime, 'token'), 'utf8')).trim(), COOKIES_PATH: path.join(runtime, 'cookies.json') }
    if (closed) return
    if (!children.has(name)) {
      const child = spawn(path.join(runtime, adapter ? 'venv/bin/python' : 'xhs'), adapter ? [path.join(resources, 'radar/service.py')] : ['-port', '127.0.0.1:18060'], { cwd: runtime, env, stdio: 'ignore' })
      children.set(name, child)
      child.once('error', () => children.delete(name)); child.once('exit', () => children.delete(name))
    }
    for (let attempt = 0; attempt < 40 && !closed && children.has(name); attempt++) {
      if (await healthy(name)) return
      await delay(125)
    }
  }
  function ensure(name) {
    if (!starting.has(name)) starting.set(name, start(name).catch(() => {}).finally(() => starting.delete(name)))
    return starting.get(name)
  }
  if (process.platform === 'darwin') {
    void readFile(path.join(runtime, 'topic-fields.json'), 'utf8').then(async text => {
      const fields = JSON.parse(text)
      if (Array.isArray(fields) && fields.length && !closed) { await ensure('xhs'); await ensure('adapter') }
    }).catch(() => {})
  }
  return {
    ready: async action => { if (process.platform === 'darwin') await Promise.all([ensure('adapter'), ...(action.startsWith('/xhs/') ? [ensure('xhs')] : [])]) },
    close: () => { closed = true; for (const child of children.values()) child.kill() },
  }
}
