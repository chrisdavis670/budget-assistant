const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron:     true,
  dataGet:        ()       => ipcRenderer.invoke('data-get'),
  dataSet:        (data)   => ipcRenderer.invoke('data-set', data),
  settingsGet:    ()       => ipcRenderer.invoke('settings-get'),
  settingsSet:    (s)      => ipcRenderer.invoke('settings-set', s),
  openDataFolder: ()       => ipcRenderer.invoke('open-data-folder'),
  pickStatements: ()       => ipcRenderer.invoke('pick-statements'),
  saveFile:       (params) => ipcRenderer.invoke('save-file', params),
  openFile:       ()       => ipcRenderer.invoke('open-file'),
  aiCall:         (params) => ipcRenderer.invoke('ai-call', params),
  googleSignIn:   (params) => ipcRenderer.invoke('google-sign-in', params),
  googleRefresh:  (params) => ipcRenderer.invoke('google-refresh', params),
  googleApi:      (params) => ipcRenderer.invoke('google-api', params),
  updateGet:      ()       => ipcRenderer.invoke('update-get'),
  updateCheck:    ()       => ipcRenderer.invoke('update-check'),
  updateInstall:  ()       => ipcRenderer.invoke('update-install'),
  onUpdate:       (fn)     => { const h = (_, s) => fn(s); ipcRenderer.on('update-state', h); return () => ipcRenderer.removeListener('update-state', h); },
});
