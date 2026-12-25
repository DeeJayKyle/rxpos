// The only bridge between the Windows app's page and the app itself: self-updates (electron/updater.cjs), tray, taskbar badge,
// and the receipt printer (electron/printer.cjs)
const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');

contextBridge.exposeInMainWorld('rxposShell', {
  ready: () => ipcRenderer.send('rxpos:ready'),
  check: () => ipcRenderer.invoke('rxpos:check'),
  apply: () => ipcRenderer.send('rxpos:apply'),
  updateInfo: () => ipcRenderer.invoke('rxpos:update-info'),
  repairUpdates: () => ipcRenderer.invoke('rxpos:update-repair'),
  setTray: (on: boolean) => ipcRenderer.send('rxpos:tray', on),
  setBadge: (n: number, png?: string) => ipcRenderer.send('rxpos:badge', n, png),
  attention: () => ipcRenderer.send('rxpos:attention'),
  show: () => ipcRenderer.send('rxpos:show'),
  // RxPos Pro: the till's state on the taskbar and tray; the Pro title bar and window glass (from the next start)
  status: (st: { sale?: boolean; waiting?: number }) => ipcRenderer.send('rxpos:status', st),
  setProFrame: (on: boolean) => ipcRenderer.send('rxpos:pro-frame', on),
  proFrame: () => ipcRenderer.invoke('rxpos:pro-frame?'),
  // 1.46: Ctrl + / − / 0 for This device's text size, till full-screen mode, and where a saved window place would open (tests)
  onZoomStep: (fn: (step: number) => void) => ipcRenderer.on('rxpos:zoom-step', (_e, step) => fn(step)),
  onZoomAdopt: (fn: (z: number) => void) => ipcRenderer.on('rxpos:zoom-adopt', (_e, z) => fn(z)),
  fullscreen: (on?: boolean) => ipcRenderer.invoke('rxpos:fullscreen', on),
  onFullscreen: (fn: (on: boolean) => void) => ipcRenderer.on('rxpos:fullscreen', (_e, on) => fn(on)),
  ownFrame: true, // the window has no title bar: the page draws Minimise, Restore and Close
  toggleFull: () => ipcRenderer.send('rxpos:toggle-full'),
  // "Exit – are you sure?" (src/components/ExitScreen.tsx)
  onAskExit: (fn: () => void) => { ipcRenderer.removeAllListeners('rxpos:ask-exit'); ipcRenderer.on('rxpos:ask-exit', () => fn()); },
  exitAsked: () => ipcRenderer.send('rxpos:exit-asked'),
  closeWindow: () => ipcRenderer.send('rxpos:close'), // as Alt+F4 (the page's own window.close() skips the window's close event)
  exit: () => ipcRenderer.send('rxpos:exit'),
  hideToTray: () => ipcRenderer.send('rxpos:hide-to-tray'),
  minimize: () => ipcRenderer.send('rxpos:minimize'),
  placeTest: (st: unknown) => ipcRenderer.invoke('rxpos:place-test', st),
  printers: (kind?: string) => ipcRenderer.invoke('rxpos:printers', kind),
  printRaw: (job: unknown) => ipcRenderer.invoke('rxpos:print-raw', job),
  onUpdateReady: (fn: (info: unknown) => void) => ipcRenderer.on('rxpos:update-ready', (_e, info) => fn(info)),
  // the key that encrypts the pharmacy on this PC, kept with Windows' protection (src/vault.ts)
  protect: (s: string) => ipcRenderer.invoke('rxpos:protect', s),
  unprotect: (s: string) => ipcRenderer.invoke('rxpos:unprotect', s),
});
