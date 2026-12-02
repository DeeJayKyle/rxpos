// The Windows app's shell (matrix E13, brief §11). A locked-down window: no Node in the page, context isolation, a
// sandbox, no new windows, no navigation away. The app is served from a private secure scheme (app://rxpos/) so the
// data worker's private storage (OPFS) works exactly as in the browser. Separate identity from the live app
// (io.github.rxpos.next): it can never install over it or read its data.
const { app, BrowserWindow, protocol, net, ipcMain, safeStorage, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
const DIST = path.join(__dirname, '..', 'dist');

// The device key is wrapped by Windows (DPAPI through safeStorage): only this Windows account on this PC can unwrap it
ipcMain.handle('key:protect', (_e, b64) => {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows key protection is not available');
  return safeStorage.encryptString(b64).toString('base64');
});
ipcMain.handle('key:unprotect', (_e, wrapped) => safeStorage.decryptString(Buffer.from(String(wrapped), 'base64')));

function open() {
  const win = new BrowserWindow({
    width: 1366, height: 860, minWidth: 360, title: 'RxPOS Next (preview)', backgroundColor: '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://rxpos/')) e.preventDefault(); });
  void win.loadURL('app://rxpos/index.html');
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const file = path.normalize(path.join(DIST, decodeURIComponent(pathname)));
    if (!file.startsWith(DIST)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  open();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) open(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
