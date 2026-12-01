import { app, ipcMain, session, WebContentsView } from 'electron'
import path from 'node:path'
import { accountLimit, accountStore, allowedWechatURL, wechatHome } from './wechat-policy.mjs'

export function installWechat(window, origin) {
  const host = window.webContents
  const accounts = accountStore(path.join(app.getPath('userData'), 'wechat-accounts.json'))
  const entries = new Map(), removing = new Set()
  let active
  const isLeads = url => { try { const page = new URL(url); return page.origin === origin && page.pathname === '/leads' } catch { return false } }
  function hide() {
    if (active) window.contentView.removeChildView(active.view)
    active = undefined
  }
  function update(entry, state) {
    entry.state = state
    if (entry === active && !host.isDestroyed()) {
      entry.view.setVisible(state === 'ready')
      host.send('wechat:state', entry.id, state)
    }
  }
  function open(entry) {
    update(entry, 'loading')
    void entry.view.webContents.loadURL(wechatHome).catch(err => { if (err.code !== 'ERR_ABORTED') update(entry, 'error') })
  }
  const partition = id => session.fromPartition(`persist:bestall-wechat-${id}`)
  function create(id) {
    const isolated = partition(id)
    isolated.setPermissionCheckHandler(() => false)
    isolated.setPermissionRequestHandler((_contents, _permission, respond) => respond(false))
    isolated.setDevicePermissionHandler(() => false)
    isolated.webRequest.onBeforeRequest((request, respond) => respond({ cancel: !allowedWechatURL(request.url, true) && !/^(?:blob:|data:)/.test(request.url) }))
    isolated.on('will-download', event => event.preventDefault())
    const view = new WebContentsView({ webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, disableDialogs: true } })
    const entry = { id, view, state: 'loading' }, contents = view.webContents
    const restrict = event => { if (!allowedWechatURL(event.url)) event.preventDefault() }
    contents.on('will-navigate', restrict)
    contents.on('will-redirect', event => { if (event.isMainFrame) restrict(event) })
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('did-start-navigation', event => { if (event.isMainFrame && !event.isSameDocument) update(entry, 'loading') })
    contents.on('did-finish-load', () => { if (entry.state !== 'error' && allowedWechatURL(contents.getURL())) update(entry, 'ready') })
    contents.on('did-fail-load', (_event, code, _description, _url, mainFrame) => { if (mainFrame && code !== -3) update(entry, 'error') })
    contents.on('render-process-gone', () => update(entry, 'error'))
    entries.set(id, entry); open(entry); return entry
  }
  function close(id) {
    const entry = entries.get(id)
    if (!entry) return
    if (active === entry) hide()
    entries.delete(id); entry.view.webContents.close()
  }
  const methods = {
    list: () => ({ accounts: accounts.list(), limit: accountLimit }),
    add: name => accounts.add(name),
    async remove(id) {
      accounts.require(id)
      if (removing.has(id)) throw new Error('正在清除此账号。')
      removing.add(id)
      try {
        close(id)
        const isolated = partition(id)
        await isolated.clearData(); await isolated.clearCache(); accounts.remove(id)
      } catch { throw new Error('未完成清除，请重试。') } finally { removing.delete(id) }
    },
    present(id, rect) {
      if (!rect || !['x','y','width','height'].every(key => Number.isFinite(rect[key]))) throw new Error('会话区域不可用。')
      const scale = host.getZoomFactor(), [width, height] = window.getContentSize()
      const x = Math.max(0, Math.round(rect.x * scale)), y = Math.max(0, Math.round(rect.y * scale))
      const bounds = { x, y, width: Math.min(width - x, Math.round(rect.width * scale)), height: Math.min(height - y, Math.round(rect.height * scale)) }
      if (bounds.width <= 0 || bounds.height <= 0) { hide(); return }
      if (removing.has(id)) throw new Error('正在清除此账号。')
      if (active?.id !== id) {
        hide(); accounts.require(id); active = entries.get(id) || create(id)
        active.view.setVisible(active.state === 'ready'); window.contentView.addChildView(active.view)
      }
      active.view.setBounds(bounds); host.send('wechat:state', id, active.state)
    },
    reopen(id) { if (active?.id === id) open(active) },
  }
  for (const [name, method] of Object.entries(methods)) ipcMain.handle(`wechat:${name}`, (event, ...args) => {
    if (event.sender !== host || event.senderFrame !== host.mainFrame || !isLeads(event.senderFrame?.url)) throw new Error('仅限本机获客线索页面。')
    return method(...args)
  })
  const onHide = event => { if (event.sender === host && event.senderFrame === host.mainFrame) hide() }
  ipcMain.on('wechat:hide', onHide)
  host.on('did-start-navigation', event => { if (event.isMainFrame && !event.isSameDocument) hide() })
  host.on('did-navigate-in-page', (_event, url, mainFrame) => { if (mainFrame && !isLeads(url)) hide() })
  host.on('render-process-gone', hide)
  window.on('closed', () => {
    active = undefined
    for (const id of entries.keys()) close(id)
    for (const name of Object.keys(methods)) ipcMain.removeHandler(`wechat:${name}`)
    ipcMain.off('wechat:hide', onHide)
  })
}
