// Workspaces: each is its own canvas (widgets in board.json, drawings in canvas.json, pictures and videos in media/).
// A workspace can be made incognito: everything in it is encrypted on disk with a key made from your password
// (scrypt, then AES-256-GCM for its board, canvas and widget data, AES-256-CTR for media so videos can still seek).
// The key lives only in this process's memory while the workspace is unlocked; it is never written anywhere.
// "main" keeps the original paths (data/board.json, data/canvas.json, data/media) so nothing moves for existing setups.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { pipeline } = require('stream/promises');

module.exports = function workspaces({ DATA, STORE, uid }) {
  const REG = path.join(DATA, 'workspaces.json'), ROOT = path.join(DATA, 'workspaces');
  const ID = /^[a-z0-9]{1,24}$/, MEDIA_NAME = /^[a-z0-9]{6,24}\.(png|jpg|gif|webp|avif|svg|bmp|mp4|webm|mov|ogv)$/;
  const keys = new Map();          // workspace id -> { json, media } keys, only while unlocked
  const boards = new Map();        // decrypted boards of unlocked incognito workspaces
  const secretItems = new Set();   // widget ids seen in incognito workspaces this session (their data must never be written in the clear)
  const fails = new Map();         // workspace id -> { n, until } wrong-password backoff

  // ---------- the registry ----------
  const load = () => {
    let r; try { r = JSON.parse(fs.readFileSync(REG, 'utf8')); } catch { r = null; }
    if (!r || !Array.isArray(r.list)) r = { active: 'main', list: [] };
    if (!r.list.some((w) => w.id === 'main')) r.list.unshift({ id: 'main', name: 'main', incognito: false, created: Date.now() });
    if (!r.list.some((w) => w.id === r.active)) r.active = 'main';
    return r;
  };
  const save = (r) => { fs.writeFileSync(REG + '.tmp', JSON.stringify(r, null, 2)); fs.renameSync(REG + '.tmp', REG); };
  const get = (id) => load().list.find((w) => w.id === id) || null;
  const dirOf = (w) => (w.id === 'main' ? DATA : path.join(ROOT, w.id));
  const locked = (w) => !!w.incognito && !keys.has(w.id);
  const pub = (w, active) => ({ id: w.id, name: w.name, incognito: !!w.incognito, locked: locked(w), active: w.id === active, created: w.created });
  const list = () => { const r = load(); return { active: r.active, list: r.list.map((w) => pub(w, r.active)) }; };
  const activeId = () => load().active;
  const mediaUrl = (w, name) => (w.id === 'main' ? '/media/' + name : `/media/${w.id}/${name}`);

  // ---------- crypto ----------
  const derive = (pw, salt) => new Promise((ok, no) => crypto.scrypt(String(pw), Buffer.from(salt, 'base64'), 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 96 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k))));
  const subkeys = (master, salt) => ({
    json: Buffer.from(crypto.hkdfSync('sha256', master, Buffer.from(salt, 'base64'), 'plane json', 32)),
    media: Buffer.from(crypto.hkdfSync('sha256', master, Buffer.from(salt, 'base64'), 'plane media', 32)),
  });
  const seal = (key, data) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv); const ct = Buffer.concat([c.update(Buffer.isBuffer(data) ? data : Buffer.from(data)), c.final()]); return Buffer.concat([Buffer.from('PLE1'), iv, c.getAuthTag(), ct]); };
  const open = (key, buf) => { if (buf.subarray(0, 4).toString() !== 'PLE1') throw new Error('not sealed'); const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(4, 16)); d.setAuthTag(buf.subarray(16, 32)); return Buffer.concat([d.update(buf.subarray(32)), d.final()]); };
  const ivPlus = (iv, n) => { const v = (BigInt('0x' + iv.toString('hex')) + BigInt(n)) % (1n << 128n); return Buffer.from(v.toString(16).padStart(32, '0'), 'hex'); };
  const MEDIA_HEAD = 20; // 'PLM1' + 16-byte iv

  /** Atomic write (temp file, then rename) so a crash never leaves half a file. */
  const put = (file, buf) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', buf); fs.renameSync(file + '.tmp', file); };
  const readSealed = (w, file) => { try { return JSON.parse(open(keys.get(w.id).json, fs.readFileSync(file)).toString('utf8')); } catch (e) { if (e.code === 'ENOENT') return undefined; throw e; } };
  const LOCKED = () => Object.assign(new Error('This workspace is locked.'), { status: 423 });
  const need = (w) => { if (!w) throw Object.assign(new Error('No such workspace.'), { status: 404 }); if (locked(w)) throw LOCKED(); return w; };

  // ---------- the board (widgets) and the canvas (tldraw's document) ----------
  const EMPTY = () => ({ name: 'Untitled', view: { x: 0, y: 0, z: 1 }, items: [] });
  function readBoard(id) {
    const w = need(get(id));
    if (!w.incognito) { try { return JSON.parse(fs.readFileSync(path.join(dirOf(w), 'board.json'), 'utf8')); } catch { return EMPTY(); } }
    if (!boards.has(w.id)) boards.set(w.id, readSealed(w, path.join(dirOf(w), 'board.json.enc')) || EMPTY());
    const b = boards.get(w.id); b.items.forEach((i) => secretItems.add(i.id)); return JSON.parse(JSON.stringify(b));
  }
  function writeBoard(id, b) {
    const w = need(get(id)); if (!b || !Array.isArray(b.items)) b = { ...EMPTY(), ...(b || {}), items: [] };
    if (!w.incognito) return put(path.join(dirOf(w), 'board.json'), JSON.stringify(b, null, 2));
    b.items.forEach((i) => secretItems.add(i.id)); boards.set(w.id, JSON.parse(JSON.stringify(b)));
    put(path.join(dirOf(w), 'board.json.enc'), seal(keys.get(w.id).json, JSON.stringify(b)));
  }
  function readCanvas(id) {
    const w = need(get(id));
    if (!w.incognito) { try { return fs.readFileSync(path.join(dirOf(w), 'canvas.json'), 'utf8'); } catch { return 'null'; } }
    const v = readSealed(w, path.join(dirOf(w), 'canvas.json.enc')); return v === undefined ? 'null' : JSON.stringify(v);
  }
  function writeCanvas(id, raw) {
    const w = need(get(id)); JSON.parse(raw); // must be JSON
    if (!w.incognito) return put(path.join(dirOf(w), 'canvas.json'), raw);
    put(path.join(dirOf(w), 'canvas.json.enc'), seal(keys.get(w.id).json, raw));
  }

  // ---------- widget data (plane.save) ----------
  // A widget in an incognito workspace keeps its data sealed inside that workspace; everyone else's stays in data/store.
  function storeHome(itemId, hint) {
    // the widget's page says which workspace it sits in (?ws=): an incognito one keeps its data sealed even before the board lists it
    const hw = hint && ID.test(hint) ? get(hint) : null;
    if (hw && hw.incognito) { secretItems.add(itemId); return keys.has(hw.id) ? { w: hw, file: path.join(dirOf(hw), 'store', itemId + '.json.enc') } : { locked: true }; }
    for (const w of load().list.filter((x) => x.incognito)) {
      const sealed = path.join(dirOf(w), 'store', itemId + '.json.enc');
      if (keys.has(w.id)) { try { if (readBoard(w.id).items.some((i) => i.id === itemId)) return { w, file: sealed }; } catch {} }
      else if (fs.existsSync(sealed)) return { w, file: sealed, locked: true };
    }
    if (secretItems.has(itemId)) return { locked: true }; // was in an incognito workspace that is locked now: never write it in the clear
    return null;
  }
  function readStore(itemId, hint) {
    const h = storeHome(itemId, hint);
    if (!h) { try { return fs.readFileSync(path.join(STORE, itemId + '.json'), 'utf8'); } catch { return 'null'; } }
    if (h.locked) throw LOCKED();
    const v = readSealed(h.w, h.file); return v === undefined ? 'null' : JSON.stringify(v);
  }
  function writeStore(itemId, data, hint) {
    const h = storeHome(itemId, hint), raw = JSON.stringify(data ?? null);
    if (!h) return put(path.join(STORE, itemId + '.json'), raw);
    if (h.locked) throw LOCKED();
    put(h.file, seal(keys.get(h.w.id).json, raw));
  }

  // ---------- media ----------
  /** Stream an upload into the workspace's media folder, encrypting it on the way in for an incognito one. */
  async function saveMedia(id, req, ext, max) {
    const w = need(get(id)), dir = path.join(dirOf(w), 'media'); fs.mkdirSync(dir, { recursive: true });
    const name = uid() + uid() + '.' + ext, file = path.join(dir, name + (w.incognito ? '.enc' : '')), out = fs.createWriteStream(file);
    let n = 0; const iv = crypto.randomBytes(16);
    if (w.incognito) out.write(Buffer.concat([Buffer.from('PLM1'), iv]));
    const cipher = w.incognito ? crypto.createCipheriv('aes-256-ctr', keys.get(w.id).media, iv) : null;
    const counter = new (require('stream').Transform)({ transform(chunk, _e, cb) { n += chunk.length; if (n > max) return cb(Object.assign(new Error('That file is over 1 GB.'), { status: 413 })); cb(null, chunk); } });
    try { await pipeline(...[req, counter, cipher, out].filter(Boolean)); }
    catch (e) { fs.rmSync(file, { force: true }); throw e.status ? e : Object.assign(new Error('The upload did not finish.'), { status: 400 }); }
    if (!n) { fs.rmSync(file, { force: true }); throw Object.assign(new Error('The file was empty.'), { status: 400 }); }
    return mediaUrl(w, name);
  }
  /** Serve /media/<name> (main) or /media/<workspace>/<name>, with byte ranges; incognito files are decrypted as they stream. */
  function serveMedia(req, res, rest, mime) {
    const parts = rest.split('/'), wid = parts.length === 2 ? parts[0] : 'main', name = parts[parts.length - 1];
    const w = ID.test(wid) ? get(wid) : null, miss = () => { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found'); };
    if (!w || !MEDIA_NAME.test(name) || parts.length > 2) return miss();
    if (locked(w)) { res.writeHead(423, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); return res.end('locked'); }
    const file = path.join(dirOf(w), 'media', name + (w.incognito ? '.enc' : '')); let st; try { st = fs.statSync(file); } catch { return miss(); }
    const size = w.incognito ? st.size - MEDIA_HEAD : st.size, type = mime[name.split('.').pop()];
    const head = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': w.incognito ? 'no-store' : 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" };
    let a = 0, b = size - 1, code = 200;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      a = m[1] ? +m[1] : Math.max(0, size - +m[2]); b = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
      if (a > b || a >= size) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
      code = 206; head['content-range'] = `bytes ${a}-${b}/${size}`;
    }
    res.writeHead(code, { ...head, 'content-length': b - a + 1 });
    if (!w.incognito) return fs.createReadStream(file, { start: a, end: b }).pipe(res);
    const fd = fs.openSync(file, 'r'), iv = Buffer.alloc(16); fs.readSync(fd, iv, 0, 16, 4); fs.closeSync(fd);
    const block = Math.floor(a / 16), d = crypto.createDecipheriv('aes-256-ctr', keys.get(w.id).media, ivPlus(iv, block));
    const skip = a % 16; let skipped = 0;
    const trim = new (require('stream').Transform)({ transform(c, _e, cb) { if (skipped < skip) { const k = Math.min(skip - skipped, c.length); skipped += k; c = c.subarray(k); } cb(null, c); } });
    pipeline(fs.createReadStream(file, { start: MEDIA_HEAD + block * 16, end: MEDIA_HEAD + b }), d, trim, res).catch(() => res.destroy());
  }

  // ---------- managing workspaces ----------
  function create(name, active = false) {
    const r = load(), w = { id: uid(), name: cleanName(name) || 'workspace', incognito: false, created: Date.now() };
    r.list.push(w); if (active) r.active = w.id; save(r); fs.mkdirSync(dirOf(w), { recursive: true }); return pub(w, r.active);
  }
  const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40);
  function rename(id, name) { const r = load(), w = r.list.find((x) => x.id === id); if (!w) throw Object.assign(new Error('No such workspace.'), { status: 404 }); const n = cleanName(name); if (!n) throw Object.assign(new Error('Give it a name.'), { status: 400 }); w.name = n; save(r); }
  /** Open a workspace: it becomes the one the canvas (and Claude's new widgets) use. Leaving an incognito workspace locks it. */
  function setActive(id) {
    const r = load(), w = r.list.find((x) => x.id === id); need(w);
    const prev = r.list.find((x) => x.id === r.active);
    r.active = id; save(r);
    if (prev && prev.id !== id && prev.incognito) lock(prev.id);
  }
  function lock(id) { keys.delete(id); boards.delete(id); }
  async function check(w, pw) {
    const f = fails.get(w.id); if (f && f.until > Date.now()) throw Object.assign(new Error(`Too many tries. Wait ${Math.ceil((f.until - Date.now()) / 1000)} seconds.`), { status: 429 });
    const k = subkeys(await derive(pw, w.salt), w.salt);
    try { if (open(k.json, Buffer.from(w.check, 'base64')).toString() !== 'plane-ok') throw 0; }
    catch { const n = (f?.n || 0) + 1; fails.set(w.id, { n, until: n >= 5 ? Date.now() + 30_000 * 2 ** Math.min(4, n - 5) : 0 }); throw Object.assign(new Error('That password is not right.'), { status: 403 }); }
    fails.delete(w.id); return k;
  }
  async function unlock(id, pw) { const w = get(id); if (!w) throw Object.assign(new Error('No such workspace.'), { status: 404 }); if (!w.incognito) return; keys.set(w.id, await check(w, pw)); }

  /** Seal everything in a workspace with a new password, then remove the readable copies. */
  async function makeIncognito(id, pw) {
    const r = load(), w = r.list.find((x) => x.id === id); need(w);
    if (w.incognito) throw Object.assign(new Error('It is already incognito.'), { status: 409 });
    if (String(pw || '').length < 4) throw Object.assign(new Error('Use at least 4 characters.'), { status: 400 });
    const board = readBoard(id), canvas = readCanvas(id), dir = dirOf(w);
    const salt = crypto.randomBytes(16).toString('base64'), k = subkeys(await derive(pw, salt), salt);
    // seal into new files first; only once all of them exist are the plain ones removed
    put(path.join(dir, 'board.json.enc'), seal(k.json, JSON.stringify(board)));
    put(path.join(dir, 'canvas.json.enc'), seal(k.json, canvas));
    for (const it of board.items) { const f = path.join(STORE, it.id + '.json'); if (fs.existsSync(f)) put(path.join(dir, 'store', it.id + '.json.enc'), seal(k.json, fs.readFileSync(f))); }
    const mdir = path.join(dir, 'media'), plainMedia = fs.existsSync(mdir) ? fs.readdirSync(mdir).filter((n) => MEDIA_NAME.test(n)) : [];
    for (const n of plainMedia) {
      const iv = crypto.randomBytes(16), out = path.join(mdir, n + '.enc');
      const ws = fs.createWriteStream(out + '.tmp'); ws.write(Buffer.concat([Buffer.from('PLM1'), iv]));
      await pipeline(fs.createReadStream(path.join(mdir, n)), crypto.createCipheriv('aes-256-ctr', k.media, iv), ws); fs.renameSync(out + '.tmp', out);
    }
    Object.assign(w, { incognito: true, salt, check: seal(k.json, 'plane-ok').toString('base64') }); save(r);
    keys.set(w.id, k); boards.set(w.id, board); board.items.forEach((i) => secretItems.add(i.id));
    for (const f of ['board.json', 'canvas.json']) fs.rmSync(path.join(dir, f), { force: true });
    for (const it of board.items) fs.rmSync(path.join(STORE, it.id + '.json'), { force: true });
    for (const n of plainMedia) fs.rmSync(path.join(mdir, n), { force: true });
  }
  /** Back to a normal workspace: needs the password; writes readable copies, then removes the sealed ones. */
  async function makeNormal(id, pw) {
    const r = load(), w = r.list.find((x) => x.id === id); if (!w) throw Object.assign(new Error('No such workspace.'), { status: 404 });
    if (!w.incognito) throw Object.assign(new Error('It is not incognito.'), { status: 409 });
    const k = await check(w, pw); keys.set(w.id, k);
    const dir = dirOf(w), board = readBoard(id), canvas = readCanvas(id);
    put(path.join(dir, 'board.json'), JSON.stringify(board, null, 2)); put(path.join(dir, 'canvas.json'), canvas);
    const sdir = path.join(dir, 'store'), sealedStores = fs.existsSync(sdir) ? fs.readdirSync(sdir).filter((n) => n.endsWith('.json.enc')) : [];
    for (const n of sealedStores) put(path.join(STORE, n.slice(0, -4)), open(k.json, fs.readFileSync(path.join(sdir, n))));
    const mdir = path.join(dir, 'media'), sealedMedia = fs.existsSync(mdir) ? fs.readdirSync(mdir).filter((n) => n.endsWith('.enc') && MEDIA_NAME.test(n.slice(0, -4))) : [];
    for (const n of sealedMedia) {
      const src = path.join(mdir, n), fd = fs.openSync(src, 'r'), iv = Buffer.alloc(16); fs.readSync(fd, iv, 0, 16, 4); fs.closeSync(fd);
      const out = path.join(mdir, n.slice(0, -4));
      await pipeline(fs.createReadStream(src, { start: MEDIA_HEAD }), crypto.createDecipheriv('aes-256-ctr', k.media, iv), fs.createWriteStream(out + '.tmp')); fs.renameSync(out + '.tmp', out);
    }
    delete w.salt; delete w.check; w.incognito = false; save(r);
    lock(w.id); board.items.forEach((i) => secretItems.delete(i.id));
    for (const f of ['board.json.enc', 'canvas.json.enc']) fs.rmSync(path.join(dir, f), { force: true });
    for (const n of sealedStores) fs.rmSync(path.join(sdir, n), { force: true });
    for (const n of sealedMedia) fs.rmSync(path.join(mdir, n), { force: true });
  }
  /** Delete a workspace and everything in it (never "main"). An incognito one must be unlocked first. */
  function remove(id) {
    if (id === 'main') throw Object.assign(new Error('The main workspace stays.'), { status: 400 });
    const r = load(), w = r.list.find((x) => x.id === id); need(w);
    for (const it of readBoard(id).items) fs.rmSync(path.join(STORE, it.id + '.json'), { force: true });
    fs.rmSync(dirOf(w), { recursive: true, force: true }); lock(id);
    r.list = r.list.filter((x) => x.id !== id); if (r.active === id) r.active = 'main'; save(r);
  }

  return { list, get, activeId, locked, readBoard, writeBoard, readCanvas, writeCanvas, readStore, writeStore, saveMedia, serveMedia, create, rename, setActive, lock, unlock, makeIncognito, makeNormal, remove, ID };
};
