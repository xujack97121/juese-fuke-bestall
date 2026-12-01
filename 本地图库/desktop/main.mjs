import { app, BrowserWindow, dialog, Menu, session, shell } from 'electron'
import path from 'node:path'
import { serveDesktop } from './server.mjs'
import { installWechat } from './wechat.mjs'

let backend, window
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), '总控台'))
app.setAppUserModelId('local.replica.controlcenter')
const front = () => { if (window) { if (window.isMinimized()) window.restore(); window.show(); window.focus() } }
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', front)
  app.on('activate', front)
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => backend?.close())
  app.whenReady().then(async () => {
    backend = await serveDesktop(path.join(process.resourcesPath, 'library'))
    const { origin } = backend
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role:'appMenu' }] : []),
      {label:'编辑', submenu:[{role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},
      {label:'导航', submenu:[{label:'返回总控台', accelerator:'CmdOrCtrl+Shift+H', click:() => window?.loadURL(origin)}, {role:'reload'}, {role:'togglefullscreen'}]},
    ]))
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => callback(permission === 'clipboard-sanitized-write' && details.requestingUrl?.startsWith(origin + '/')))
    window = new BrowserWindow({ width:1280,height:880,minWidth:540,minHeight:480,backgroundColor:'#faf9f5',title:'Bestall',show:false,
      webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false,preload:path.join(app.getAppPath(),'wechat-preload.cjs'),additionalArguments:[`--bestall-origin=${origin}`]} })
    installWechat(window, origin)
    const openExternal = url => { if (/^https?:\/\//i.test(url)) void shell.openExternal(url).catch(() => {}) }
    window.webContents.on('will-navigate', (event, url) => { if (new URL(url).origin !== origin) { event.preventDefault(); openExternal(url) } })
    window.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return {action:'deny'} })
    window.once('ready-to-show', front)
    window.on('closed', () => { window = undefined })
    await window.loadURL(origin + '/')
  }).catch(error => { dialog.showErrorBox('Bestall 无法启动', error.code === 'EADDRINUSE' ? '本机端口 5274 已被占用。请关闭占用它的程序后重试。' : error.message); app.quit() })
}
