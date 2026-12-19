// Plane desktop shell: starts the Plane server in-process and shows it in a native window.
const { app, BrowserWindow, Menu, Tray, nativeImage, shell, globalShortcut, screen, ipcMain, Notification } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const { ready } = require('../server.js');

if (!app.requestSingleInstanceLock()) app.quit();
let win = null, quick = null, home = '', tray = null, quitting = false;
const startHidden = process.argv.includes('--hidden');

// Quick ask: a small prompt by your cursor, opened from anywhere by tapping Ctrl+Shift.
// The window is made once and kept warm (hidden), so a tap shows it at once instead of starting a new page each time.
// While it's empty it rides along with the pointer; once you type (or an answer is showing) it stays put so you can read.
const W = 320, H = 210, GAP = 10; // the prompt sits just below-right of the pointer
let follow = null, quickState = 'quick:idle', lastFx = false, lastFy = false;
function makeQuick() {
  if (!home) return null;
  if (quick && !quick.isDestroyed()) return quick;
  quick = new BrowserWindow({ show: false, width: W, height: H, frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } });
  quick.setAlwaysOnTop(true, 'screen-saver');
  quick.setIgnoreMouseEvents(true); // clicks fall through to whatever is under it; you type, Enter sends, Esc closes
  quickState = 'quick:idle';
  quick.webContents.on('page-title-updated', (_e, t) => { if (t.startsWith('quick:hide')) hideQuick(); else quickState = t; });
  quick.loadURL(home + '#quick');
  // clicking away puts it away, unless there is a question or an answer on it
  quick.on('blur', () => { if (quickState === 'quick:idle') hideQuick(); });
  quick.on('closed', () => { stopFollow(); quick = null; });
  return quick;
}
function stopFollow() { if (follow) { clearInterval(follow); follow = null; } }
function hideQuick() { stopFollow(); if (quick && !quick.isDestroyed() && quick.isVisible()) quick.hide(); }
/** where the window goes for a pointer position: beside it, flipped at the screen's edges */
function spot(p) {
  const d = screen.getDisplayNearestPoint(p).workArea;
  const fx = p.x + GAP + W > d.x + d.width, fy = p.y + GAP + H > d.y + d.height;
  return { x: Math.round(fx ? p.x - W - GAP : p.x + GAP), y: Math.round(fy ? p.y - H - GAP : p.y + GAP), fx, fy };
}
function place(p) {
  const t = spot(p);
  quick.setBounds({ x: t.x, y: t.y, width: W, height: H }); // setBounds, not setPosition: on scaled displays setPosition lets the window creep bigger
  if (t.fx !== lastFx || t.fy !== lastFy) { lastFx = t.fx; lastFy = t.fy; quick.webContents.executeJavaScript(`(()=>{const h=document.documentElement.dataset;${t.fx ? 'h.fx=1' : 'delete h.fx'};${t.fy ? 'h.fy=1' : 'delete h.fy'}})()`).catch(() => {}); }
  return t;
}
function toggleQuick() {
  if (quick && !quick.isDestroyed() && quick.isVisible()) { hideQuick(); return; }
  if (!makeQuick()) return;
  let last = screen.getCursorScreenPoint(), at = place(last), tick = 0;
  quick.webContents.executeJavaScript('window.__planeQuickOpen && window.__planeQuickOpen()').catch(() => {});
  quick.show(); quick.focus();
  stopFollow();
  follow = setInterval(() => {
    if (!quick || quick.isDestroyed() || !quick.isVisible()) return stopFollow();
    const p = screen.getCursorScreenPoint();
    if (p.x === last.x && p.y === last.y) return; // nothing moved: no work at all
    last = p;
    if (quickState === 'quick:idle') at = place(p); // rides along with the pointer while empty
    else if (++tick % 3 === 0) quick.webContents.executeJavaScript(`window.__planeCursor={x:${p.x - at.x},y:${p.y - at.y}}`).catch(() => {}); // pinned: the mascot's eyes follow you
  }, 8);
}

// Tap Ctrl+Shift anywhere. Windows only: a tiny PowerShell script (electron/ctrlshift.ps1) reports lone taps.
let tapWatcher = null;
function watchTap() {
  if (process.platform !== 'win32') return;
  tapWatcher = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'ctrlshift.ps1')], { windowsHide: true });
  let buf = ''; tapWatcher.stdout.on('data', (d) => { buf += d; const l = buf.split('\n'); buf = l.pop(); if (l.some((x) => x.trim() === 'tap')) toggleQuick(); });
  tapWatcher.on('exit', () => { tapWatcher = null; });
}

async function open() {
  const port = await ready;
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({ show: !startHidden,
    width: 1440, height: 900, minWidth: 760, minHeight: 520, title: 'Plane', backgroundColor: '#d5d7db',
    // frameless: the page draws its own thin title bar with caption buttons (src/components/TitleBar.tsx)
    frame: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js') },
  });
  home = `http://127.0.0.1:${port}/`;
  setTimeout(makeQuick, 1500); // warm the quick-ask window once the app is up, so Ctrl+Shift shows it instantly
  // Keep the app on its own origin; anything else opens in the real browser.
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(home)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.on('focus', () => win.flashFrame(false));
  win.on('maximize', () => win.webContents.send('win:maximized', true));
  win.on('unmaximize', () => win.webContents.send('win:maximized', false));
  win.loadURL(home);
  // Closing the window hides Plane to the tray: it keeps running so Ctrl+Shift still works from anywhere.
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  if (startHidden) win.hide(); else win.show();
}

const fromWin = (e) => BrowserWindow.fromWebContents(e.sender);
ipcMain.handle('win:minimize', (e) => fromWin(e)?.minimize());
ipcMain.handle('win:toggle-maximize', (e) => { const w = fromWin(e); if (w) w.isMaximized() ? w.unmaximize() : w.maximize(); });
ipcMain.handle('win:close', (e) => fromWin(e)?.close()); // hides to the tray, see the close handler
ipcMain.handle('win:state', (e) => ({ maximized: !!fromWin(e)?.isMaximized() }));
// Voice typing: press Win+H for the user, which opens Windows' own dictation into whatever field has focus (here, the chat box).
// A fixed script, no input from the page.
const WIN_H = "Add-Type -Name K -Namespace P -MemberDefinition '[DllImport(\"user32.dll\")] public static extern void keybd_event(byte k, byte s, uint f, System.UIntPtr e);'; [P.K]::keybd_event(0x5B,0,0,[UIntPtr]::Zero); [P.K]::keybd_event(0x48,0,0,[UIntPtr]::Zero); [P.K]::keybd_event(0x48,0,2,[UIntPtr]::Zero); [P.K]::keybd_event(0x5B,0,2,[UIntPtr]::Zero)";
ipcMain.handle('win:dictate', () => { if (process.platform !== 'win32') return false; spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_H], { windowsHide: true }); return true; });

// ---------- notifications ----------
// Windows shows a banner only for an app with an id; unpackaged (npm start) that id is Electron's own path.
app.setAppUserModelId(app.isPackaged ? 'app.plane.desktop' : process.execPath);
const banners = new Map(); // kept so a banner's click still reaches us after it leaves the screen
const pngData = (u) => (/^data:image\/png;base64,[A-Za-z0-9+/=]{1,400000}$/.test(u) ? nativeImage.createFromDataURL(u) : null);
ipcMain.handle('notify:show', (e, n) => {
  if (!win || e.sender !== win.webContents || !Notification.isSupported()) return false;
  const chat = /^[a-z0-9]{1,40}$/i.test(n?.chat || '') ? n.chat : '';
  const icon = pngData(String(n?.icon || ''));
  const b = new Notification({ title: String(n?.title || 'Plane').slice(0, 120), body: String(n?.body || '').slice(0, 300), silent: true, ...(icon ? { icon } : {}) });
  const id = Math.random().toString(36).slice(2);
  banners.set(id, b); if (banners.size > 30) banners.delete(banners.keys().next().value);
  b.on('click', () => { showMain(); if (chat) win.webContents.send('notify:open', chat); banners.delete(id); });
  b.on('close', () => banners.delete(id));
  b.show();
  if (!win.isFocused()) win.flashFrame(true); // the taskbar button blinks until Plane is looked at
  return true;
});
ipcMain.on('notify:badge', (e, { count, icon } = {}) => {
  if (!win || e.sender !== win.webContents) return;
  const n = Math.max(0, Math.min(999, Number(count) || 0));
  if (process.platform === 'win32') win.setOverlayIcon(n ? pngData(String(icon || '')) : null, n ? `${n} unread` : '');
  else app.setBadgeCount(n);
  if (tray) tray.setToolTip(n ? `Plane: ${n} unread` : 'Plane: tap Ctrl+Shift to ask');
});

function showMain() { if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
const openAtLogin = () => app.getLoginItemSettings({ path: process.execPath, args: [app.getAppPath(), '--hidden'] }).openAtLogin;
function buildTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')));
  tray.setToolTip('Plane: tap Ctrl+Shift to ask');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Open Plane', click: showMain },
    { label: 'Quick ask (tap Ctrl+Shift)', click: toggleQuick },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: openAtLogin(), click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked, path: process.execPath, args: [app.getAppPath(), '--hidden'] }) },
    { type: 'separator' },
    { label: 'Quit Plane', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu()); tray.on('click', showMain);
}

app.on('second-instance', showMain);
app.on('before-quit', () => { quitting = true; });
app.whenReady().then(async () => { await open(); buildTray(); });
// Another app may already own a shortcut, so try a few and tell the window which one won (shown in Settings).
const KEYS = ['Control+Shift+Space', 'Control+Alt+Space', 'Control+Shift+J'];
app.whenReady().then(() => { const k = KEYS.find((a) => { try { return globalShortcut.register(a, toggleQuick); } catch { return false; } }); console.log(k ? 'Quick ask shortcut: ' + k : 'No free shortcut for quick ask'); });
app.whenReady().then(watchTap);
app.on('will-quit', () => { globalShortcut.unregisterAll(); tapWatcher?.kill(); });
app.on('window-all-closed', () => { /* stay in the tray */ });
