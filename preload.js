const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  locales: ipcRenderer.sendSync('locales'),
  load: () => ipcRenderer.invoke('load'),
  save: (text) => ipcRenderer.invoke('save', text),
  saveSync: (text) => ipcRenderer.sendSync('save-sync', text),
  setTheme: (dark) => ipcRenderer.send('theme', dark),
  openJson: (title) => ipcRenderer.invoke('open-json', title),
  saveJson: (name, text) => ipcRenderer.invoke('save-json', name, text),
  copy: (text) => ipcRenderer.invoke('copy', text),
  net: {
    info: () => ipcRenderer.invoke('net-info'),
    on: (fn) => ipcRenderer.on('net', (_e, ...a) => fn(...a)),
    setPeers: (keys, door) => ipcRenderer.invoke('net-peers', keys, door),
    send: (peer, msg) => ipcRenderer.send('net-send', peer, msg),
    sign: (text) => ipcRenderer.invoke('net-sign', text),
    verify: (text, sig, key) => ipcRenderer.invoke('net-verify', text, sig, key),
    random: (n) => ipcRenderer.invoke('net-random', n),
    googleToken: () => ipcRenderer.invoke('google-token'),
    verifyGoogle: (token, peer) => ipcRenderer.invoke('google-verify', token, peer),
    googleIn: (page) => ipcRenderer.invoke('google-in', page),
    googleCancel: () => ipcRenderer.invoke('google-cancel'),
    googleOut: () => ipcRenderer.invoke('google-out'),
  },
});
