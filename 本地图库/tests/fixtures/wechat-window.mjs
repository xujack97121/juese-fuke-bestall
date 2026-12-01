import { app, BrowserWindow } from 'electron'
import { fileURLToPath } from 'node:url'
import { installWechat } from '../../desktop/wechat.mjs'

const origin = new URL(process.env.BASE_URL || 'http://127.0.0.1:5273').origin
app.setPath('userData', process.env.WECHAT_TEST_PROFILE)
app.on('session-created', isolated => {
  if (isolated.storagePath?.includes('bestall-wechat-')) isolated.protocol.handle('https', () => new Response('<title>Offline login fixture</title><p>Fixture</p>', { headers: { 'Content-Type': 'text/html' } }))
})
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, width: 1280, height: 880, webPreferences: {
    sandbox: true, contextIsolation: true, nodeIntegration: false,
    preload: fileURLToPath(new URL('../../desktop/wechat-preload.cjs', import.meta.url)), additionalArguments: [`--bestall-origin=${origin}`],
  } })
  installWechat(window, origin)
  await window.loadURL(`${origin}/leads`)
})
