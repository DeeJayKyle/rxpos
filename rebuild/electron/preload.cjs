// The only bridge from the page to the Windows shell: protect and unprotect the device key with Windows (DPAPI)
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('rxposShell', {
  platform: 'windows',
  protect: (b64) => ipcRenderer.invoke('key:protect', String(b64)),
  unprotect: (wrapped) => ipcRenderer.invoke('key:unprotect', String(wrapped)),
});
