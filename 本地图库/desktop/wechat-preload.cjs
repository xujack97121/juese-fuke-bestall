const { contextBridge, ipcRenderer } = require('electron')

if (process.isMainFrame && process.argv.includes(`--bestall-origin=${location.origin}`)) {
  contextBridge.exposeInMainWorld('bestallWechat', {
    list: () => ipcRenderer.invoke('wechat:list'),
    add: name => ipcRenderer.invoke('wechat:add', name),
    remove: id => ipcRenderer.invoke('wechat:remove', id),
    present: (id, bounds) => ipcRenderer.invoke('wechat:present', id, bounds),
    reopen: id => ipcRenderer.invoke('wechat:reopen', id),
    hide: () => ipcRenderer.send('wechat:hide'),
    onState(listener) {
      const receive = (_event, id, state) => listener(id, state)
      ipcRenderer.on('wechat:state', receive)
      return () => ipcRenderer.removeListener('wechat:state', receive)
    },
  })
}
