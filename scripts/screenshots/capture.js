// Takes the documentation screenshots: runs Plane's server on demo data and photographs scenes in an offscreen window.
// run.js starts it with PORT, PLANE_DATA and PLANE_WIDGETS set: electron capture.js <project> <out dir>. ONLY=hero,dark… takes some.
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const [project, out] = process.argv.slice(-2);
fs.mkdirSync(out, { recursive: true });
const { ready } = require(path.join(project, 'server.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

process.on('unhandledRejection', (e) => { console.error(e && e.stack || e); app.exit(2); });
app.whenReady().then(async () => {
  const port = await ready, home = `http://127.0.0.1:${port}/`;
  const win = new BrowserWindow({ width: 1440, height: 900, show: false, frame: false, webPreferences: { offscreen: true, contextIsolation: true } });
  win.webContents.setFrameRate(30);
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => { await wait(400); const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(out, name + '.png'), img.toPNG()); console.log('saved', name); };
  const scene = async (state, settle = 3500) => {
    await win.loadURL(home);
    await js(`localStorage.clear(); ${Object.entries(state).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('')} 1`);
    await win.loadURL(home); win.webContents.setZoomFactor(1); await wait(settle);
    // with the chat open, step back so the whole board fits beside it
    await js(state['plane.chat'] === '1' ? `window.planeBoard.setCamera({ x: 81, y: 150, z: 0.72 }); 1` : `window.planeBoard.setCamera({ x: 62, y: 40, z: 0.98 }); 1`); await wait(600);
  };
  const click = (text) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => (x.getAttribute('aria-label') || x.textContent || '').trim().toLowerCase() === ${JSON.stringify(text.toLowerCase())}); if (b) b.click(); return !!b; })()`);
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null, want = (n) => !only || only.includes(n);

  if (want('hero')) { await scene({ 'plane.cur': 'cday', 'plane.chat': '1', 'plane.skin': 'grok' }); await shot('hero'); }
  if (want('dark')) { await scene({ 'plane.cur': 'cday', 'plane.chat': '1', 'plane.skin': 'midnight' }); await shot('dark'); }
  if (want('canvas')) { await scene({ 'plane.cur': 'cday', 'plane.chat': '0', 'plane.skin': 'grok' }); await shot('canvas'); }
  if (want('guides')) {
    // drag the green note a little so the alignment guides and distances show (the mouse is never released)
    await scene({ 'plane.cur': 'cday', 'plane.chat': '0', 'plane.skin': 'grok' });
    const at = await js(`(() => { const b = window.planeBoard, c = b.camera, r = document.querySelector('.pb-view').getBoundingClientRect(); const s = b.get('n3'); return { x: (s.x + 100 + c.x) * c.z + r.left, y: (s.y + 100 + c.y) * c.z + r.top }; })()`);
    const send = (type, x, y) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
    send('mouseMove', at.x, at.y); send('mouseDown', at.x, at.y);
    for (let i = 1; i <= 12; i++) { send('mouseMove', at.x + i * 0.3, at.y - i * 4.6); await wait(30); }
    await shot('guides'); send('mouseUp', at.x - 60, at.y + 41);
  }
  if (want('notifications')) { await scene({ 'plane.cur': 'cday', 'plane.chat': '1', 'plane.skin': 'grok' }); await click('settings'); await wait(500); await click('notifications'); await shot('settings-notifications'); }
  if (want('apps')) { await scene({ 'plane.cur': 'cday', 'plane.chat': '1', 'plane.skin': 'grok' }); await click('settings'); await wait(500); await click('widgets & mods'); await shot('settings-widgets'); }
  if (want('quick')) {
    // the Ctrl+Shift prompt, shown over a patch of canvas
    const q = new BrowserWindow({ width: 760, height: 220, show: false, frame: false, webPreferences: { offscreen: true } });
    await q.loadURL(`http://localhost:${port}/#quick`); q.webContents.setZoomFactor(2); await wait(1500);
    await q.webContents.executeJavaScript(`document.documentElement.style.background = '#efeee9'; document.body.style.background = 'transparent'; document.documentElement.style.backgroundImage = 'linear-gradient(#dedcd6 1px, transparent 1px), linear-gradient(90deg, #dedcd6 1px, transparent 1px)'; document.documentElement.style.backgroundSize = '12px 12px'; document.querySelector('.qa').style.width = '380px'; document.querySelector('.qa').style.padding = '24px'; 1`);
    q.webContents.focus(); for (const ch of 'make me a pomodoro timer') q.webContents.sendInputEvent({ type: 'char', keyCode: ch });
    await wait(600); fs.writeFileSync(path.join(out, 'quick-ask.png'), (await q.webContents.capturePage()).toPNG()); console.log('saved quick-ask');
  }
  app.exit(0);
});

