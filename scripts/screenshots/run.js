// Regenerates the screenshots in docs/images: `npm run screenshots` (build the UI first with `npm run build`).
// It seeds a throwaway demo canvas in your temp folder, runs Plane's server on it with the example widgets on port 4849,
// and photographs each scene in a hidden window. Your own data/ is never read or touched.
// Only some scenes: `npm run screenshots -- hero dark` (hero, dark, canvas, guides, notifications, apps, quick).
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');

const root = path.join(__dirname, '..', '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'plane-shots-'));
const out = path.join(root, 'docs', 'images');
if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) { console.error('Build the UI first: npm run build'); process.exit(1); }

execFileSync(process.execPath, [path.join(__dirname, 'seed.js'), data], { stdio: 'inherit' });
const electron = require('electron'); // the path to the Electron binary, when required from Node
const env = { ...process.env, PORT: '4849', PLANE_DATA: data, PLANE_WIDGETS: path.join(root, 'examples') };
const only = process.argv.slice(2);
if (only.length) env.ONLY = only.join(',');
const r = spawnSync(electron, [path.join(__dirname, 'capture.js'), root, out], { env, stdio: 'inherit' });
fs.rmSync(data, { recursive: true, force: true });
process.exit(r.status ?? 1);
