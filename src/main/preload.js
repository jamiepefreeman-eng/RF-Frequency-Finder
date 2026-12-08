const { contextBridge, ipcRenderer } = require('electron');

// The only bridge between the window and the computer.
contextBridge.exposeInMainWorld('rff', {
  status: () => ipcRenderer.invoke('scanner:status'),
  startScan: (opts) => ipcRenderer.invoke('scan:start', opts),
  stopScan: () => ipcRenderer.invoke('scan:stop'),
  onSweep: (fn) => ipcRenderer.on('scan:sweep', (_e, s) => fn(s)),
  onError: (fn) => ipcRenderer.on('scan:error', (_e, m) => fn(m)),
  onStopped: (fn) => ipcRenderer.on('scan:stopped', () => fn()),
  saveFile: (defaultName, content, filters) => ipcRenderer.invoke('file:save', { defaultName, content, filters }),
  openFile: (filters) => ipcRenderer.invoke('file:open', { filters }),
  openLink: (url) => ipcRenderer.invoke('link:open', url)
});
