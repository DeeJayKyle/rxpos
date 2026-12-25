const { app, BrowserWindow, Menu, shell, Tray, nativeImage, ipcMain, screen } = require('electron') as typeof import('electron');
const path = require('path') as typeof import('path');
const { pathToFileURL } = require('url') as typeof import('url');

// Keep using the data folder from before the rename (PharmaPOS → RxPOS) so offline data, sign-ins and settings carry over
app.setPath('userData', path.join(app.getPath('appData'), 'PharmaPOS'));

// `RxPOS.exe --hub --key=YOUR-SECRET [--port 8686]` runs this PC as the sync hub for other devices (no window).
const HUB_MODE = process.argv.includes('--hub');

if (HUB_MODE) {
  const keyArg = process.argv.find((a) => a.startsWith('--key='));
  if (keyArg) process.env.RXPOS_HUB_SECRET = keyArg.slice('--key='.length);
  app.whenReady().then(() => {
    process.env.RXPOS_DATA ||= path.join(app.getPath('userData'), 'hub-data');
    import(pathToFileURL(path.join(__dirname, '..', 'server', 'hub.mjs')).href).catch((e) => {
      console.error(e);
      app.quit();
    });
  });
  app.on('window-all-closed', () => {}); // keep running
} else {
  if (!app.requestSingleInstanceLock()) app.quit();

  let win: InstanceType<typeof BrowserWindow> | null = null;
  const updater = require('./updater.cjs') as { register(): void; attach(w: InstanceType<typeof BrowserWindow>): void };
  // Remember the window's size, position and maximised state between runs
  const fs = require('fs') as typeof import('fs');
  const stateFile = path.join(app.getPath('userData'), 'window-state.json');
  const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return {}; } };
  // 2026-11-26 (on-device data security, src/vault.ts): the key that encrypts the pharmacy on this PC is itself kept
  // with Windows' own protection (DPAPI, through safeStorage), tied to this Windows account, so a copy of the data
  // folder can't be opened on another PC or by another account. null: not available here (the page keeps its own key).
  const { safeStorage } = require('electron') as typeof import('electron');
  ipcMain.handle('rxpos:protect', (_e, s) => (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(String(s)).toString('base64') : null));
  ipcMain.handle('rxpos:unprotect', (_e, s) => safeStorage.decryptString(Buffer.from(String(s), 'base64')));
  // 1.46: the saved place is used only while a third of the window is still on a connected screen (a second monitor
  // unplugged would otherwise open RxPOS where nobody can see it); else centred on the main screen, shrunk to fit
  const placeOf = (st: any) => {
    const w = st.width || 1366, h = st.height || 860;
    const shown = (d: any) => { const a = d.workArea; const ow = Math.min(st.x + w, a.x + a.width) - Math.max(st.x, a.x), oh = Math.min(st.y + h, a.y + a.height) - Math.max(st.y, a.y); return ow > 0 && oh > 0 && ow * oh >= (w * h) / 3 && st.y >= a.y - 8; };
    if (Number.isFinite(st.x) && Number.isFinite(st.y) && screen.getAllDisplays().some(shown)) return { width: w, height: h, x: st.x, y: st.y };
    const a = screen.getPrimaryDisplay().workArea;
    return { width: Math.min(w, a.width), height: Math.min(h, a.height) };
  };
  ipcMain.handle('rxpos:place-test', (_e, st) => placeOf(st || {})); // for the tests: where a saved state would open
  function createWindow() {
    const st = readState();
    win = new BrowserWindow({
      ...placeOf(st),
      // 25 Dec 2026 (the owner): RxPOS always opens in full screen, over the taskbar, unless This device → Full screen was
      // switched off on this PC (`windowed`). F11 switches for now only: the next start is full screen again
      fullscreen: !st.windowed,
      // 15 Dec 2026 (RxPos Pro): small enough to snap to half a screen beside another app (the pages fit narrow windows)
      minWidth: 640,
      minHeight: 560,
      // 25 Dec 2026 (the owner: "like Serato"): no Windows title bar; the page's own top bar moves the window and holds
      // Minimise, Restore and Close (src/components/WindowButtons.tsx), so it looks the same in full screen and in a window
      titleBarStyle: 'hidden',
      // RxPos Pro's window glass, when this PC chose it (This device → Look; it takes effect at the next start)
      ...(process.platform === 'win32' && st.proFrame ? { backgroundMaterial: 'mica' as const } : {}),
      title: 'RxPOS',
      backgroundColor: '#0b1220',
      autoHideMenuBar: true,
      show: false,
      icon: path.join(__dirname, '..', 'build', 'icon.png'),
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: false, preload: path.join(__dirname, 'preload.cjs') },
    });
    // never both: on Windows, maximising a window that opens in full screen takes it out again and the taskbar shows
    if (st.windowed && st.maximized) win.maximize();
    // 1.46: one text size. Ctrl + / Ctrl − / Ctrl 0 and Ctrl + wheel change This device's "Text size" (src/device.ts),
    // so the setting and the keys always agree; a window zoom saved by an older version is handed over to it once
    win.webContents.on('did-finish-load', () => {
      win!.webContents.setZoomFactor(1);
      const z = readState().zoom;
      if (z && z !== 1) { win!.webContents.send('rxpos:zoom-adopt', z); try { fs.writeFileSync(stateFile, JSON.stringify({ ...readState(), zoom: 1 })); } catch {} }
    });
    win.webContents.on('zoom-changed', (_e, dir) => win!.webContents.send('rxpos:zoom-step', dir === 'in' ? 1 : -1));
    win.once('ready-to-show', () => { win!.show(); if (!st.windowed && !win!.isFullScreen()) win!.setFullScreen(true); });
    const save = () => { try { fs.writeFileSync(stateFile, JSON.stringify({ ...readState(), ...win!.getNormalBounds(), maximized: win!.isMaximized(), fullscreen: win!.isFullScreen() })); } catch {} };
    win.on('enter-full-screen', () => win!.webContents.send('rxpos:fullscreen', true));
    win.on('leave-full-screen', () => win!.webContents.send('rxpos:fullscreen', false));
    // minimised from full screen (the taskbar shows then): back to full screen when it is opened again
    let wasFull = false;
    win.on('minimize', () => { wasFull = win!.isFullScreen(); });
    win.on('restore', () => { if (wasFull && !win!.isFullScreen()) win!.setFullScreen(true); wasFull = false; });
    win.on('query-session-end', () => { quitting = true; }); // Windows shutting down or signing out: really close
    win.on('close', (e) => {
      save();
      if (quitting) return;
      // the page asks "Exit – are you sure?" and backs up first; a page that doesn't answer (still starting, or crashed)
      // never keeps the window open: it hides to the tray when This device says so, else it closes
      e.preventDefault();
      if (askTimer) return;
      win!.webContents.send('rxpos:ask-exit');
      askTimer = setTimeout(() => { askTimer = null; if (keepInTray) hideToTray(); else exitApp(); }, 2000);
    });
    updater.attach(win);
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
    // Open web links in the default browser and tel:/mailto:/WhatsApp links in their own apps, never inside the app window
    win.webContents.setWindowOpenHandler(({ url, frameName }) => {
      // the customer's screen (the till's Customer display button): its own window, full screen on a second monitor
      if (url.startsWith('file:') && url.includes('#/display') && frameName === 'rxpos-display') {
        const ext = screen.getAllDisplays().find((d) => d.id !== screen.getPrimaryDisplay().id);
        return { action: 'allow', overrideBrowserWindowOptions: { title: 'RxPOS – customer screen', autoHideMenuBar: true, backgroundColor: '#0a1629', icon: path.join(__dirname, '..', 'build', 'icon.png'),
          ...(ext ? { x: ext.bounds.x, y: ext.bounds.y, width: ext.bounds.width, height: ext.bounds.height, fullscreen: true } : { width: 1024, height: 720 }),
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } } };
      }
      // Open in a new window (1.46): one of the app's own pages beside the till; the stores already cope with two windows
      if (url.startsWith('file:') && /#\/[a-z-]*/.test(url) && frameName.startsWith('rxpos-page')) {
        return { action: 'allow', overrideBrowserWindowOptions: { title: 'RxPOS', titleBarStyle: 'hidden', width: 1100, height: 760, minWidth: 640, minHeight: 480, autoHideMenuBar: true, backgroundColor: '#0b1220', icon: path.join(__dirname, '..', 'build', 'icon.png'),
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, preload: path.join(__dirname, 'preload.cjs') } } };
      }
      if (/^(https?|tel|mailto|whatsapp):/.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (e, url) => {
      if (!url.startsWith('file:')) { e.preventDefault(); if (/^(https?|tel|mailto|whatsapp):/.test(url)) shell.openExternal(url); }
    });
    // Camera (prescription photos), microphone (calls, voice notes), notifications: allowed only for the app's own
    // local pages (1.7 checks the requesting origin, so a navigated-to remote page can never request them).
    win.webContents.session.setPermissionRequestHandler((wc, permission, cb, details) => {
      const own = String(details?.requestingUrl || '').startsWith('file://');
      cb(own && ['media', 'notifications', 'geolocation', 'clipboard-read', 'clipboard-sanitized-write'].includes(permission));
    });
    // Content-Security-Policy for the app window: its own files plus the RxPOS cloud and the weather service, nothing else.
    const CSP = "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; "
      + "script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; "
      + "media-src 'self' blob: https:; font-src 'self' data:; worker-src 'self' blob:; "
      + "connect-src 'self' https://rxposug.com https://www.rxposug.com https://api.rxposug.com wss://api.rxposug.com https://api.open-meteo.com https://geocoding-api.open-meteo.com";
    win.webContents.session.webRequest.onHeadersReceived((details, cb) => {
      cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP], 'X-Content-Type-Options': ['nosniff'] } });
    });
  }

  // the taskbar's jump list (right-click RxPOS): straight to a page; a second start with --open=… goes to that page
  const openArg = (argv: string[]) => (argv.find((a) => a.startsWith('--open=')) || '').slice(7);
  const goTo = (route: string) => { if (route && /^\/[a-z-]*$/.test(route)) win?.webContents.executeJavaScript(`location.hash = '#${route}'`).catch(() => {}); };
  app.on('second-instance', (_e, argv) => { showWindow(); goTo(openArg(argv)); });

  // ---------- tray, taskbar badge and notifications (src/badges.ts) ----------
  let tray: InstanceType<typeof Tray> | null = null, keepInTray = false, quitting = false, unread = 0;
  app.on('before-quit', () => { quitting = true; });
  function showWindow() {
    if (!win) return;
    if (!win.isVisible()) win.show();
    if (win.isMinimized()) win.restore();
    win.focus();
  }
  function showTray() {
    if (tray) return;
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png')).resize({ width: 16, height: 16 }));
    tray.setToolTip('RxPOS');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open RxPOS', click: showWindow }, { type: 'separator' }, { label: 'Quit RxPOS', click: () => { quitting = true; app.quit(); } }]));
    tray.on('click', showWindow);
    if (!readState().trayHint) {
      tray.displayBalloon?.({ title: 'RxPOS is still running', content: 'New messages and calls will still pop up. Right-click this icon to quit.', iconType: 'info' });
      try { fs.writeFileSync(stateFile, JSON.stringify({ ...readState(), trayHint: true })); } catch {}
    }
  }
  let askTimer: ReturnType<typeof setTimeout> | null = null;
  const exitApp = () => { quitting = true; app.quit(); };
  const hideToTray = () => { win?.hide(); showTray(); }; // messages and calls still arrive
  ipcMain.on('rxpos:exit-asked', () => { if (askTimer) clearTimeout(askTimer); askTimer = null; if (win?.isMinimized()) win.restore(); });
  ipcMain.on('rxpos:close', (e) => BrowserWindow.fromWebContents(e.sender)?.close());
  ipcMain.on('rxpos:exit', exitApp);
  ipcMain.on('rxpos:hide-to-tray', hideToTray);
  ipcMain.on('rxpos:tray', (_e, on) => { keepInTray = !!on; if (!on && tray) { tray.destroy(); tray = null; } });
  ipcMain.on('rxpos:badge', (_e, n, png) => {
    unread = n | 0;
    app.setBadgeCount?.(unread);
    if (process.platform === 'win32' && win) win.setOverlayIcon(unread && png ? nativeImage.createFromDataURL(png) : null, unread ? `${unread} unread` : '');
    tray?.setToolTip(unread ? `RxPOS · ${unread} unread` : 'RxPOS');
  });
  // the till's state on the taskbar and in the tray (src/prolookhost.tsx): a sale open, records waiting to go up
  ipcMain.on('rxpos:status', (_e, st) => {
    const sale = !!st?.sale, waiting = Number(st?.waiting) || 0;
    if (win) win.setProgressBar(sale ? 1 : -1, { mode: sale ? 'paused' : 'none' });
    tray?.setToolTip(['RxPOS', unread ? `${unread} unread` : '', waiting ? `${waiting} waiting to go to the cloud` : 'everything sent', sale ? 'a sale is open' : ''].filter(Boolean).join(' · '));
  });
  ipcMain.on('rxpos:pro-frame', (_e, on) => { try { fs.writeFileSync(stateFile, JSON.stringify({ ...readState(), proFrame: !!on })); } catch {} });
  ipcMain.handle('rxpos:pro-frame?', () => !!readState().proFrame);
  // Till full-screen mode (This device, 1.46); the window that asked is the one changed
  ipcMain.handle('rxpos:fullscreen', (e, on) => { const w = BrowserWindow.fromWebContents(e.sender); if (w && typeof on === 'boolean') { w.setFullScreen(on); if (w === win) { try { fs.writeFileSync(stateFile, JSON.stringify({ ...readState(), fullscreen: on, windowed: !on })); } catch {} } } return !!w?.isFullScreen(); });
  // full screen has no title bar: the page's own Minimise button (src/components/WindowButtons.tsx)
  ipcMain.on('rxpos:minimize', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize());
  // …and Restore: full screen ↔ a window, for now only (the next start is full screen again unless it is switched off)
  ipcMain.on('rxpos:toggle-full', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (!w) return; const full = w.isFullScreen(); if (full && w.isMaximized()) w.unmaximize(); w.setFullScreen(!full); });
  ipcMain.on('rxpos:attention', () => { if (win && !win.isFocused()) win.flashFrame(true); });
  ipcMain.on('rxpos:show', showWindow);
  // receipts straight to the thermal printer, and the cash drawer (src/printer.ts, electron/printer.cjs)
  require('./printer.cjs').register(ipcMain, () => win);

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      // Refresh = sync now and update the page in place (src/refresh.tsx); Reload app restarts the page
      { label: 'File', submenu: [
        { label: 'Refresh', accelerator: 'F5', click: (_i, w: any) => w?.webContents.executeJavaScript("window.dispatchEvent(new Event('rxpos-refresh'))").catch(() => {}) },
        { label: 'Refresh', accelerator: 'CmdOrCtrl+R', visible: false, acceleratorWorksWhenHidden: true, click: (_i, w: any) => w?.webContents.executeJavaScript("window.dispatchEvent(new Event('rxpos-refresh'))").catch(() => {}) },
        { label: 'Reload app', accelerator: 'CmdOrCtrl+Shift+R', click: (_i, w: any) => w?.webContents.reloadIgnoringCache() },
        { type: 'separator' }, { role: 'quit' },
      ] },
      // DevTools only in development, never in a packaged production build (1.7)
      { label: 'View', submenu: [
        ...([['Larger text', 'CmdOrCtrl+=', 1], ['Larger text', 'CmdOrCtrl+Plus', 1], ['Smaller text', 'CmdOrCtrl+-', -1], ['Normal text size', 'CmdOrCtrl+0', 0]] as const).map(([label, accelerator, step], i) => ({ label, accelerator, visible: i !== 1, acceleratorWorksWhenHidden: true,
          click: (_i: any, w: any) => w?.webContents.send('rxpos:zoom-step', step) })),
        { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }])] },
    ])
  );

  if (process.platform === 'win32') app.setAppUserModelId('io.github.rxpos');
  app.whenReady().then(() => {
    updater.register(); // newest downloaded build, served under the installed files' addresses
    createWindow();
    if (process.platform === 'win32') {
      const task = (title: string, route: string) => ({ program: process.execPath, arguments: (app.isPackaged ? '' : `"${app.getAppPath()}" `) + `--open=${route}`, iconPath: process.execPath, iconIndex: 0, title, description: title });
      app.setUserTasks([task('New sale', '/pos'), task('Add stock', '/add-stock'), task('Inventory', '/inventory'), task('Reports', '/reports')]);
    }
    const first = openArg(process.argv);
    if (first) win?.webContents.once('did-finish-load', () => setTimeout(() => goTo(first), 1500));
    app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
  });
  app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
}
