// Plane server: zero dependencies. Serves the app + widgets, persists the board,
// pushes live-reload events, and lets the canvas talk to Claude Code.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 4747;
const CLIENT = path.join(ROOT, 'dist'); // built React app (npm run build); in dev, Vite serves the UI and proxies here
const WIDGETS = process.env.PLANE_WIDGETS ? path.resolve(process.env.PLANE_WIDGETS) : path.join(ROOT, 'widgets'); // PLANE_WIDGETS: a separate folder for tests
const DATA = process.env.PLANE_DATA ? path.resolve(process.env.PLANE_DATA) : path.join(ROOT, 'data'); // PLANE_DATA: run on another data folder (testing)
const STORE = path.join(DATA, 'store');
fs.mkdirSync(STORE, { recursive: true });
fs.mkdirSync(WIDGETS, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.wasm': 'application/wasm',
};

// ---------- helpers ----------
const clients = new Set();
const broadcast = (ev) => { const s = `data: ${JSON.stringify(ev)}\n\n`; for (const c of clients) c.write(s); };
const readJSON = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
const writeJSON = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 2)); };
const safeId = (s) => /^[\w.-]{1,80}$/.test(s || '') && !s.includes('..');
const send = (res, code, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const body = (req) => new Promise((resolve) => {
  let b = ''; req.on('data', (d) => { b += d; if (b.length > 25e6) req.destroy(); });
  req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { resolve({}); } });
});

function listWidgets() {
  const out = [];
  for (const d of fs.readdirSync(WIDGETS, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith('_')) continue;
    const dir = path.join(WIDGETS, d.name), view = fs.existsSync(path.join(dir, 'index.html')), mod = fs.existsSync(path.join(dir, 'mod.js'));
    if (!view && !mod) continue;
    const m = readJSON(path.join(dir, 'widget.json'), {});
    out.push({ id: d.name, name: m.name || d.name, icon: m.icon || '▫', description: m.description || '', w: m.w || 360, h: m.h || 280, frameless: !!m.frameless, header: !!m.header, view, mod });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- packages: a widget/app/mod is a folder; a .plane file is that folder in one file ----------
function packWidget(id) {
  const dir = path.join(WIDGETS, id), files = {};
  (function walk(d, rel) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const p = path.join(d, e.name), r = rel ? rel + '/' + e.name : e.name;
      e.isDirectory() ? walk(p, r) : (files[r] = fs.readFileSync(p).toString('base64'));
    }
  })(dir, '');
  const m = readJSON(path.join(dir, 'widget.json'), {});
  return { plane: 1, id, name: m.name || id, files };
}
function installPackage(pkg) {
  if (!pkg || pkg.plane !== 1 || !safeId(pkg.id) || pkg.id.startsWith('_') || typeof pkg.files !== 'object') throw new Error('not a valid .plane package');
  const dir = path.join(WIDGETS, pkg.id); let total = 0;
  for (const [rel, b64] of Object.entries(pkg.files)) {
    if (rel.includes('\\') || rel.startsWith('/') || rel.split('/').some((s) => !s || s === '..' || s === '.')) throw new Error('bad path in package: ' + rel);
    total += b64.length; if (total > 40e6) throw new Error('package too large');
  }
  for (const [rel, b64] of Object.entries(pkg.files)) {
    const f = path.join(dir, ...rel.split('/'));
    if (!f.startsWith(dir + path.sep)) throw new Error('bad path in package');
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  }
  return pkg.id;
}

const uid = () => Math.random().toString(36).slice(2, 9);
// workspaces: each has its own board, canvas and media; an incognito one is encrypted and needs its password (see workspaces.js)
const ws = require('./workspaces')({ DATA, STORE, uid });
const loadBoard = (id = ws.activeId()) => ws.readBoard(id);   // throws (status 423) while that workspace is locked
const saveBoard = (b, id = ws.activeId()) => ws.writeBoard(id, b);
const conn = require('./connectors')({ DATA, uid, PORT, notify: () => broadcast({ type: 'connections' }) }); // connected apps (MCP servers)

// A widget type Claude created during a run is put on the canvas for the user automatically.
function placeNew(before) {
  const fresh = listWidgets().filter((w) => w.view && !before.has(w.id));
  if (!fresh.length) return [];
  if (ws.locked(ws.get(ws.activeId()))) return []; // a locked workspace can't take new widgets; they stay in the add menu
  const board = loadBoard(), v = board.view || { x: 0, y: 0, z: 1 };
  fresh.forEach((def, i) => {
    const cx = (-v.x + 560) / v.z, cy = (-v.y + 340) / v.z, z = Math.max(0, ...board.items.map((it) => it.z || 0)) + 1;
    board.items.push({ id: uid(), type: def.id, x: Math.round(cx - def.w / 2 + i * 32), y: Math.round(cy - def.h / 2 + i * 32), w: def.w, h: def.h, z, auto: true }); // auto: the open canvas finds it a free spot in view
  });
  saveBoard(board); broadcast({ type: 'board' });
  return fresh.map((w) => w.id);
}

// ---------- settings the user can change from the canvas (data/settings.json) ----------
const SETTINGS = path.join(DATA, 'settings.json');
// A model picks the engine too: Claude Code ids, "codex[:model]" (ChatGPT through OpenAI's Codex CLI) or "gemini[:model]" (Google's Gemini CLI).
// '' = Claude Code's own default. Every value is checked against these patterns before it goes near a command line.
const CLAUDE_MODELS = ['', 'claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'sonnet', 'opus', 'haiku'];
const MODELS = CLAUDE_MODELS; // listed in /api/info
const validModel = (m) => typeof m === 'string' && (CLAUDE_MODELS.includes(m) || /^(codex|gemini)(:[A-Za-z0-9._-]{1,60})?$/.test(m));
const engineOf = (m) => (m.startsWith('codex') ? 'codex' : m.startsWith('gemini') ? 'gemini' : 'claude');
const PERMISSIONS = ['acceptEdits', 'plan', 'default'];          // never bypassPermissions: that would be switched on from a web page
const loadSettings = () => { const s = readJSON(SETTINGS, {}); return { model: validModel(s.model) ? s.model : '', permission: PERMISSIONS.includes(s.permission) ? s.permission : 'acceptEdits' }; };

// ---------- Claude Code bridge: many chats, approvals, usage ----------
let ai = null; // { child, chat } while a run is going
const CHATS = path.join(DATA, 'chats'), USAGE = path.join(DATA, 'usage.json');
fs.mkdirSync(CHATS, { recursive: true });
const SESSION_OK = (s) => /^[\w-]{8,64}$/.test(s || '');
const chatFile = (id) => path.join(CHATS, id + '.json');
const loadChat = (id) => { if (!safeId(id)) return null; const c = readJSON(chatFile(id), null); return c && { id, title: String(c.title || 'new chat'), session: SESSION_OK(c.session) ? c.session : '', model: validModel(c.model) ? c.model : '', backup: validModel(c.backup) ? c.backup : '', instructions: String(c.instructions || '').slice(0, 2000), widgets: Array.isArray(c.widgets) ? c.widgets.filter((w) => typeof w === 'string').slice(0, 100) : [], skills: Array.isArray(c.skills) ? c.skills.filter((k) => /^[a-z0-9][a-z0-9-]{0,39}$/.test(k)).slice(0, 30) : [], pinned: !!c.pinned, unread: !!c.unread, archived: !!c.archived, updated: c.updated || 0, messages: Array.isArray(c.messages) ? c.messages : [] }; };
const saveChat = (c, touch = true) => writeJSON(chatFile(c.id), { title: c.title, session: c.session, model: c.model || '', backup: c.backup || '', instructions: c.instructions || '', widgets: c.widgets || [], skills: c.skills || [], pinned: !!c.pinned, unread: !!c.unread, archived: !!c.archived, updated: touch ? Date.now() : c.updated || Date.now(), messages: c.messages.slice(-400) });
const newChat = (title = 'new chat') => { const c = { id: uid(), title, session: '', model: '', messages: [] }; saveChat(c); return c; };
const listChats = () => fs.readdirSync(CHATS).filter((f) => f.endsWith('.json')).map((f) => loadChat(f.slice(0, -5))).filter(Boolean)
  .sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated)).map((c) => { const last = [...c.messages].reverse().find((m) => m.role === 'assistant' || m.role === 'user'); return { id: c.id, title: c.title, updated: c.updated, pinned: c.pinned, unread: c.unread, archived: c.archived, waiting: waitingFor(c), preview: last ? plainText(last.text).slice(0, 90) : '' }; });
const plainText = (t) => String(t).replace(/[*`#|>_]+/g, '').replace(/\s+/g, ' ').trim();
/** What a chat is waiting on you for, "Waiting for you": an approval it asked for, or a question its last reply ended on. */
function waitingFor(c) {
  if (ai?.chat === c.id) return '';
  const pending = [...c.messages].reverse().find((m) => m.role === 'ask' && m.ask?.status === 'pending');
  if (pending) return 'allow ' + plainText(pending.ask.tool) + '?';
  const last = [...c.messages].reverse().find((m) => m.role === 'assistant' || m.role === 'user');
  if (!last || last.role !== 'assistant') return '';
  const lines = String(last.text).trim().split('\n').map(plainText).filter(Boolean), q = lines.reverse().find((l) => /\?$/.test(l));
  return q && lines.indexOf(q) < 3 ? q.slice(0, 90) : '';
}
function addMsg(chatId, role, text, extra = {}) {
  const c = loadChat(chatId); if (!c) return null;
  const m = { id: uid(), role, text: String(text).slice(0, 20000), t: Date.now(), ...extra };
  c.messages.push(m);
  if (role === 'user' && c.title === 'new chat') c.title = String(text).replace(/\s+/g, ' ').slice(0, 42);
  saveChat(c); return m;
}
function recordUsage(j, chat = '', routine = '') {
  const u = j.usage || {}, runs = readJSON(USAGE, []);
  runs.push({ chat, ...(routine ? { routine } : {}), t: Date.now(), cost: Number(j.total_cost_usd) || 0, ms: Number(j.duration_ms) || 0, turns: Number(j.num_turns) || 0, input: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), output: u.output_tokens || 0, error: !!j.is_error });
  writeJSON(USAGE, runs.slice(-500)); broadcast({ type: 'ai', kind: 'usage' });
}
function usageSummary() {
  const runs = readJSON(USAGE, []), now = Date.now(), day = 864e5, sum = (from) => runs.filter((r) => r.t >= from).reduce((a, r) => ({ runs: a.runs + 1, cost: a.cost + r.cost, input: a.input + r.input, output: a.output + r.output, ms: a.ms + r.ms }), { runs: 0, cost: 0, input: 0, output: 0, ms: 0 });
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  // "Last 7 days": each chat's share, with the routines that ran in it underneath
  const names = new Map(loadRoutines().map((r) => [r.id, r.name])), by = new Map();
  for (const r of runs.filter((x) => x.t >= now - 7 * day && x.chat)) {
    const add = (o) => { o.runs++; o.cost += r.cost; o.tokens += r.input + r.output; };
    if (!by.has(r.chat)) { const c = loadChat(r.chat); by.set(r.chat, { id: r.chat, title: c ? c.title : 'deleted chat', gone: !c, runs: 0, cost: 0, tokens: 0, routines: new Map() }); }
    const g = by.get(r.chat); add(g);
    if (r.routine) { if (!g.routines.has(r.routine)) g.routines.set(r.routine, { id: r.routine, name: names.get(r.routine) || 'a routine', runs: 0, cost: 0, tokens: 0 }); add(g.routines.get(r.routine)); }
  }
  const chats = [...by.values()].map((g) => ({ ...g, routines: [...g.routines.values()].sort((a, b) => b.cost - a.cost || b.tokens - a.tokens) })).sort((a, b) => b.cost - a.cost || b.tokens - a.tokens);
  return { today: sum(d0.getTime()), week: sum(now - 7 * day), all: sum(0), recent: runs.slice(-12).reverse(), chats };
}

// opts.allow: a rule the user just approved (written to a throwaway settings file, never put on the command line)
// opts.model: run with this model instead of the chat's (used for the backup); opts.quick: the small cursor prompt
function runClaude(prompt, chatId, opts = {}) {
  if (ai) return false;
  const chat = loadChat(chatId); if (!chat) return false;
  const cfg = loadSettings(); // settings come from fixed lists and patterns, and the session id is pattern-checked, so all are safe on the command line
  const model = opts.quick ? 'haiku' : validModel(opts.model) ? opts.model : chat.model || cfg.model;
  const engine = engineOf(model), sub = model.includes(':') ? model.split(':')[1] : '';
  let bin, args, tmp = null, mcp = null;
  if (engine === 'claude') {
    bin = process.env.CLAUDE_BIN || 'claude';
    args = ['-p', '--permission-mode', cfg.permission, '--output-format', 'stream-json', '--verbose'];
    if (model) args.push('--model', model);
    if (chat.session && !opts.model) args.push('--resume', chat.session);
    if (opts.allow) { tmp = path.join(DATA, `allow-${uid()}.json`); writeJSON(tmp, { permissions: { allow: [opts.allow] } }); args.push('--settings', `"${tmp}"`); }
    mcp = conn.configFor(); if (mcp) args.push('--mcp-config', `"${mcp}"`); // only a server-made temp path goes on the command line
  } else if (engine === 'codex') {
    // ChatGPT through the Codex CLI: edits inside this project only; "plan only" keeps it read-only
    bin = process.env.CODEX_BIN || 'codex';
    args = ['exec', '--json', '--skip-git-repo-check', '--sandbox', cfg.permission === 'plan' ? 'read-only' : 'workspace-write'];
    if (sub) args.push('-m', sub);
    args.push('-');
  } else {
    // Gemini CLI: auto-accepts file edits (like "build freely"); shell commands still need its own approval, which a run cannot give, so they are skipped
    bin = process.env.GEMINI_BIN || 'gemini';
    args = ['--output-format', 'stream-json', '--approval-mode', cfg.permission === 'plan' ? 'default' : 'auto_edit'];
    if (sub) args.push('-m', sub);
  }
  const before = new Set(listWidgets().filter((w) => w.view).map((w) => w.id));
  if (!opts.silentUser) { const m = addMsg(chatId, 'user', prompt); broadcast({ type: 'ai', chat: chatId, kind: 'user', text: prompt, id: m.id }); }
  const child = spawn(bin, args, { cwd: ROOT, shell: true, windowsHide: true });
  ai = { child, chat: chatId };
  broadcast({ type: 'ai', chat: chatId, kind: 'start', engine });
  let buf = '', said = false, failed = false, geminiText = '', lastText = '', lastErr = '', asks = 0;
  const say = (kind, text, extra) => { if (kind === 'text') { said = true; lastText = text; } if (kind === 'err') { failed = true; lastErr = text; } if (kind === 'ask') asks++; const m = addMsg(chatId, kind === 'text' ? 'assistant' : kind, text, extra); broadcast({ type: 'ai', chat: chatId, kind, text, id: m?.id, ...extra }); };
  const flushGemini = () => { if (geminiText.trim()) say('text', geminiText.trim()); geminiText = ''; };
  const line = (l) => {
    if (!l.trim()) return;
    let j; try { j = JSON.parse(l); } catch { if (engine === 'gemini') geminiText += l + '\n'; else say('text', l); return; }
    if (engine === 'claude') {
      if (j.session_id && !opts.model) { const c = loadChat(chatId); if (c && SESSION_OK(j.session_id)) { c.session = j.session_id; saveChat(c); } }
      if (j.type === 'assistant') for (const c of j.message?.content || []) {
        if (c.type === 'text' && c.text.trim()) say('text', c.text);
        if (c.type === 'tool_use') { const t = c.input?.file_path || c.input?.command || c.input?.pattern || ''; say('tool', `${c.name} ${String(t).slice(0, 120)}`); }
      }
      if (j.type === 'result') {
        recordUsage(j, chatId, opts.routine);
        if (j.is_error) failed = true;
        if (j.is_error && /conversation/i.test(String(j.result))) { const c = loadChat(chatId); if (c) { c.session = ''; saveChat(c); } }
        // Anything Claude was not allowed to do becomes a card the user answers in one tap.
        for (const d of j.permission_denials || []) {
          const input = d.tool_input || {}, what = input.command || input.file_path || input.url || input.pattern || JSON.stringify(input);
          say('ask', String(what).slice(0, 400), { ask: { tool: String(d.tool_name || 'tool').slice(0, 40), input, status: 'pending' } });
        }
      }
    } else if (engine === 'codex') {
      // newer Codex prints {type:"item.completed", item:{...}}; older prints {msg:{type:...}}
      const it = j.type === 'item.completed' ? j.item || {} : j.msg || {};
      const kind = it.type || j.type;
      if (kind === 'agent_message') say('text', String(it.text ?? it.message ?? ''));
      else if (kind === 'command_execution' || kind === 'exec_command_begin') say('tool', `Bash ${String(it.command ?? (Array.isArray(it.command) ? it.command.join(' ') : '')).slice(0, 120)}`);
      else if (kind === 'file_change' || kind === 'patch_apply_begin') say('tool', `Edit ${(it.changes || []).map((c) => c.path).join(', ').slice(0, 120)}`);
      else if (kind === 'mcp_tool_call') say('tool', `${it.server || 'app'} ${it.tool || ''}`);
      else if (kind === 'error' || j.type === 'turn.failed' || j.type === 'error') say('err', String(it.message || j.error?.message || j.message || 'Codex failed').slice(0, 500));
      else if (j.type === 'turn.completed') recordUsage({ usage: j.usage || {}, total_cost_usd: 0 }, chatId, opts.routine);
    } else {
      if (j.type === 'message' && j.role === 'assistant') geminiText += j.content || '';
      else if (j.type === 'tool_use') { flushGemini(); const p = j.parameters || {}; say('tool', `${j.tool_name || 'tool'} ${String(p.file_path || p.absolute_path || p.command || p.pattern || '').slice(0, 120)}`); }
      else if (j.type === 'error') say('err', String(j.message || 'Gemini failed').slice(0, 500));
      else if (j.type === 'result') { flushGemini(); const st = j.stats || {}; recordUsage({ usage: { input_tokens: st.input_tokens || 0, output_tokens: st.output_tokens || 0 }, total_cost_usd: 0, duration_ms: st.duration_ms, is_error: j.status === 'error' }, chatId, opts.routine); if (j.status === 'error') failed = true; }
    }
  };
  const done = (code) => {
    if (buf) line(buf); buf = ''; if (engine === 'gemini') flushGemini();
    ai = null; if (tmp) fs.rm(tmp, { force: true }, () => {}); if (mcp) fs.rm(mcp, { force: true }, () => {});
    const built = placeNew(before) || []; if (built.length) { const cc = loadChat(chatId); if (cc) { cc.widgets = [...new Set([...(cc.widgets || []), ...built])]; saveChat(cc); } }
    broadcast({ type: 'ai', chat: chatId, kind: 'done' });
    // the chat's backup takes over once when the main model fails without answering
    const c = loadChat(chatId);
    if (!opts.quick && !opts.model && !said && (failed || code) && c?.backup && c.backup !== model) {
      const nice = { 'claude-fable-5-2': 'Fable 5.2', 'claude-opus-5-5': 'Opus 5.5', 'claude-sonnet-5-5': 'Sonnet 5.5', 'claude-haiku-5-5': 'Haiku 5.5', codex: 'ChatGPT', gemini: 'Gemini' }[c.backup] || c.backup;
      say('tool', `Switching to the backup, ${nice}`);
      setTimeout(() => runClaude(prompt, chatId, { model: c.backup, silentUser: true, routine: opts.routine }), 300);
      return; // the backup's run sends the notification
    }
    // Something worth telling the person about: the app turns it into a banner and a ping
    // (unless they're looking at that chat). Asks and failures always; a finished reply only if they keep those on.
    if (opts.quick) return; // the quick-ask bubble shows its own answer
    const title = c?.title || 'Plane', clip = (t) => plainText(String(t || '')).replace(/\s+/g, ' ').trim().slice(0, 180);
    const kind = asks ? 'approval' : (failed || code) && !said ? (opts.routine ? 'routine-failed' : 'failed') : 'done';
    const body = kind === 'approval' ? (asks > 1 ? `Needs your OK for ${asks} things` : 'Needs your OK to go on')
      : kind === 'done' ? clip(lastText) || 'Done'
      : clip(lastErr) || (opts.routine ? 'A routine could not finish' : 'Could not finish');
    broadcast({ type: 'notify', id: uid(), kind, chat: chatId, title, body, routine: !!opts.routine, at: Date.now() });
  };
  child.stdout.on('data', (d) => { buf += d; const parts = buf.split('\n'); buf = parts.pop(); parts.forEach(line); });
  child.stderr.on('data', (d) => { const t = String(d).trim(); if (t && engine === 'claude') say('err', t.slice(0, 500)); else if (t && /error|not found|not recognized|unauthor|login|auth/i.test(t)) say('err', t.slice(0, 500)); });
  child.on('error', (e) => { say('err', `Could not start "${bin}": ${e.message}`); done(1); });
  child.on('close', (code) => { if (ai?.child === child) done(code); });
  // The prompt goes over stdin so nothing user-typed ever touches a shell command line.
  const history = engine === 'claude' ? '' : historyPrefix(chatId);
  child.stdin.end(opts.quick ? quickPrefix() + prompt : chatPrefix(chatId) + history + prompt);
  return true;
}
// ---------- other AIs: is each CLI installed and signed in; install it and open its sign-in when the user asks ----------
// Only fixed strings go on these command lines. Sign-in happens in the CLI's own window/browser; Plane never sees a password or token.
const os = require('os');
const PROVIDERS = {
  claude: { name: 'Claude', bin: 'claude', pkg: '@anthropic-ai/claude-code', login: 'claude', signedIn: () => true },
  codex: { name: 'ChatGPT', bin: 'codex', pkg: '@openai/codex', login: 'codex login', signedIn: () => fs.existsSync(path.join(os.homedir(), '.codex', 'auth.json')) || !!process.env.OPENAI_API_KEY },
  gemini: { name: 'Gemini', bin: 'gemini', pkg: '@google/gemini-cli', login: 'gemini', signedIn: () => fs.existsSync(path.join(os.homedir(), '.gemini', 'oauth_creds.json')) || !!process.env.GEMINI_API_KEY || !!process.env.GOOGLE_API_KEY },
};
const providerBin = (id) => (id === 'claude' ? process.env.CLAUDE_BIN : id === 'codex' ? process.env.CODEX_BIN : process.env.GEMINI_BIN) || PROVIDERS[id].bin;
const which = (bin) => new Promise((res) => { if (/[\\/]|\s/.test(bin)) return res(true); const c = spawn(process.platform === 'win32' ? 'where' : 'which', [bin], { windowsHide: true }); c.on('close', (code) => res(code === 0)); c.on('error', () => res(false)); });
const installing = new Set();
async function providerStatus() {
  const out = {};
  for (const [id, p] of Object.entries(PROVIDERS)) { const installed = await which(providerBin(id)); out[id] = { name: p.name, installed, signedIn: installed && p.signedIn(), installing: installing.has(id) }; }
  return out;
}
function installProvider(id) {
  const p = PROVIDERS[id]; if (!p || installing.has(id)) return false;
  installing.add(id); broadcast({ type: 'providers' });
  const c = spawn('npm', ['install', '-g', p.pkg], { shell: true, windowsHide: true });
  let log = ''; c.stdout.on('data', (d) => (log += d)); c.stderr.on('data', (d) => (log += d));
  c.on('close', (code) => { installing.delete(id); broadcast({ type: 'providers', id, installed: code === 0, error: code === 0 ? '' : log.trim().split('\n').slice(-3).join(' ').slice(0, 300) }); });
  c.on('error', (e) => { installing.delete(id); broadcast({ type: 'providers', id, installed: false, error: e.message }); });
  return true;
}
// Sign-in opens the CLI in its own terminal window, where it opens the browser; the user finishes there.
function signInProvider(id) {
  const p = PROVIDERS[id]; if (!p) return false;
  if (process.platform === 'win32') spawn('cmd.exe', ['/c', 'start', '""', 'cmd', '/k', p.login], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: false }).unref();
  else if (process.platform === 'darwin') spawn('osascript', ['-e', `tell application "Terminal" to do script "${p.login}"`], { detached: true, stdio: 'ignore' }).unref();
  else spawn('x-terminal-emulator', ['-e', p.login], { detached: true, stdio: 'ignore' }).unref();
  return true;
}

// ---------- your real AI plan usage ("64% used · weekly limit resets in 16 hours") ----------
// Each AI's command-line tool keeps your sign-in on this computer. Plane reads that token only here, sends it only to the
// company that issued it (Anthropic or OpenAI) to ask how much of your plan is used, and keeps only the percentages and
// reset times. The token never reaches the page, a log, or a file.
const https = require('https');
const getJson = (url, headers) => new Promise((resolve) => {
  const req = https.get(url, { headers: { Accept: 'application/json', 'User-Agent': 'plane-usage/1', ...headers }, timeout: 8000 }, (res) => {
    let b = ''; res.on('data', (d) => { if (b.length < 200000) b += d; });
    res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch {} resolve({ status: res.statusCode, json: j }); });
  });
  req.on('timeout', () => req.destroy(new Error('timed out'))); req.on('error', (e) => resolve({ status: 0, error: e.message }));
});
const readJsonFile = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const pctOf = (v) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(100, v <= 1 && v > 0 && !Number.isInteger(v) ? v * 100 : v)) : null);
const win = (label, used, resetsAt) => (used == null ? null : { label, used: Math.round(used), resetsAt: resetsAt || null });
async function claudePlan() {
  const cred = readJsonFile(path.join(os.homedir(), '.claude', '.credentials.json'))?.claudeAiOauth;
  if (!cred?.accessToken) return { id: 'claude', name: 'Claude', state: 'no-sign-in', note: 'Claude Code is not signed in with a Claude plan on this computer (or uses an API key).' };
  const plan = String(cred.subscriptionType || '').replace(/^./, (c) => c.toUpperCase()) || null;
  if (cred.expiresAt && cred.expiresAt < Date.now()) return { id: 'claude', name: 'Claude', plan, state: 'expired', note: 'Your Claude sign-in needs a refresh: send any message with Claude and it renews.' };
  const r = await getJson('https://api.anthropic.com/api/oauth/usage', { Authorization: 'Bearer ' + cred.accessToken, 'anthropic-beta': 'oauth-2025-04-20' });
  if (r.status !== 200 || !r.json) return { id: 'claude', name: 'Claude', plan, state: 'error', note: r.status === 401 ? 'Claude says the sign-in is no longer valid.' : 'Could not read usage from Claude' + (r.status ? ' (' + r.status + ')' : '') + '.' };
  const j = r.json, windows = [], models = [];
  const add = (label, node) => { const w = node && win(label, pctOf(node.utilization), node.resets_at); if (w) windows.push(w); };
  add('5-hour', j.five_hour); add('Weekly', j.seven_day);
  for (const [k, v] of Object.entries(j)) { const m = k.match(/^seven_day_(.+)$/); if (m && v && typeof v === 'object' && v.utilization != null) models.push(win('Weekly ' + m[1].replace(/_/g, ' '), pctOf(v.utilization), v.resets_at)); }
  if (Array.isArray(j.limits)) for (const l of j.limits) { const kind = String(l.kind || ''); const w = win(kind === 'session' ? '5-hour' : kind === 'weekly_all' ? 'Weekly' : kind.replace(/_/g, ' '), pctOf(l.percent), l.resets_at); if (w && !windows.some((x) => x.label === w.label)) windows.push(w); }
  return { id: 'claude', name: 'Claude', plan, state: 'ok', windows, models: models.filter(Boolean) };
}
async function codexPlan() {
  const a = readJsonFile(path.join(os.homedir(), '.codex', 'auth.json')), t = a?.tokens || {};
  const token = t.access_token || a?.access_token; if (!token) return { id: 'codex', name: 'ChatGPT', state: 'no-sign-in', note: 'ChatGPT (Codex) is not signed in on this computer.' };
  const headers = { Authorization: 'Bearer ' + token }; if (t.account_id) headers['ChatGPT-Account-Id'] = t.account_id;
  const r = await getJson('https://chatgpt.com/backend-api/wham/usage', headers);
  if (r.status !== 200 || !r.json) return { id: 'codex', name: 'ChatGPT', state: 'error', note: 'Could not read usage from ChatGPT' + (r.status ? ' (' + r.status + ')' : '') + '.' };
  const j = r.json, rl = j.rate_limit || j, windows = [];
  for (const key of ['primary_window', 'secondary_window']) {
    const w = rl[key]; if (!w || typeof w.used_percent !== 'number') continue;
    const secs = w.limit_window_seconds || (w.window_minutes ? w.window_minutes * 60 : 0);
    const resets = w.reset_at ? new Date(typeof w.reset_at === 'number' ? w.reset_at * 1000 : w.reset_at).toISOString() : typeof w.reset_after_seconds === 'number' ? new Date(Date.now() + w.reset_after_seconds * 1000).toISOString() : null;
    windows.push(win(secs && secs <= 6 * 3600 ? '5-hour' : 'Weekly', w.used_percent, resets));
  }
  return { id: 'codex', name: 'ChatGPT', plan: j.plan_type ? String(j.plan_type).replace(/^./, (c) => c.toUpperCase()) : null, state: 'ok', windows };
}
let planCache = null;
async function planUsage(force) {
  if (!force && planCache && Date.now() - planCache.at < 60000) return planCache.data;
  const data = { at: Date.now(), providers: await Promise.all([claudePlan(), codexPlan()]) };
  planCache = { at: Date.now(), data }; return data;
}

// ---------- files: what a chat made or changed, and a safe way to read or edit one project file ----------
const TEXT_EXT = /\.(md|markdown|txt|html?|css|js|mjs|cjs|ts|tsx|jsx|json|csv|tsv|svg|xml|ya?ml|py|sh|ps1)$/i;
const BLOCKED = /^(data|node_modules|\.git|dist|electron)(\/|$)|(^|\/)\.env|\.(key|pem)$/i;
function projectFile(rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 400) return null;
  const abs = path.resolve(ROOT, rel), r = path.relative(ROOT, abs).split(path.sep).join('/');
  if (r.startsWith('..') || path.isAbsolute(r) || BLOCKED.test(r) || !TEXT_EXT.test(r)) return null;
  try { if (!fs.statSync(abs).isFile()) return null; } catch { return null; }
  return { abs, rel: r };
}
function chatFiles(c) {
  const seen = new Map();
  for (const m of c.messages) {
    if (m.role !== 'tool') continue;
    const mm = String(m.text).match(/^(Write|Edit|MultiEdit|NotebookEdit|write_file|replace|edit)\s+(.+)$/); if (!mm) continue;
    for (const one of mm[2].split(/,\s*/)) { const f = projectFile(path.isAbsolute(one) ? path.relative(ROOT, one) : one); if (f) seen.set(f.rel, f); }
  }
  return [...seen.values()].map((f) => { const st = fs.statSync(f.abs); return { path: f.rel, name: path.basename(f.rel), size: st.size, mtime: st.mtimeMs }; }).sort((a, b) => b.mtime - a.mtime).slice(0, 30);
}

// ---------- skills: reusable instructions you write once and switch on per chat (data/skills.json) ----------
const SKILLS = path.join(DATA, 'skills.json');
const loadSkills = () => { const l = readJSON(SKILLS, []); return Array.isArray(l) ? l : []; };
const cleanSkill = (k) => { const name = String(k.name || '').trim().slice(0, 60); const id = String(k.id || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || uid(); return name && String(k.text || '').trim() ? { id, name, desc: String(k.desc || '').trim().slice(0, 140), text: String(k.text).trim().slice(0, 6000) } : null; };

// Codex and Gemini do not share Claude's saved session, so they get the last few messages of the chat as context.
const historyPrefix = (id) => {
  const c = loadChat(id); if (!c) return '';
  const msgs = c.messages.filter((m) => m.role === 'user' || m.role === 'assistant').slice(-13, -1);
  return msgs.length ? '[Earlier in this chat:\n' + msgs.map((m) => (m.role === 'user' ? 'User: ' : 'You: ') + m.text.slice(0, 1500)).join('\n') + ']\n\n' : '';
};
// Each chat has its own memory: notes in data/memory/<chat>.md that Claude reads and adds to.
const chatMemFile = (id) => path.join(DATA, 'memory', id + '.md');
const chatPrefix = (id) => {
  const chat = loadChat(id), notes = loadNotes(chatMemFile(id)), rel = 'data/memory/' + id + '.md', ins = chat?.instructions || '';
  const on = loadSkills().filter((k) => chat?.skills?.includes(k.id));
  return '[Plane: ' + (ins ? 'the user\'s standing instructions for this chat: ' + ins + '\n' : '') + (on.length ? 'Skills switched on for this chat (follow them when they apply):\n' + on.map((k) => '## ' + k.name + '\n' + k.text).join('\n') + '\n' : '') + 'this chat has its own memory file, ' + rel + '. '
    + (notes.length ? 'What this chat remembers:\n' + notes.map((n) => '- ' + n).join('\n') + '\n' : 'It is empty so far. ')
    + 'When the user states a lasting preference or fact for this chat, or says "remember", append one short "- " bullet to that file. Do not mention this note.]\n\n';
};
const quickPrefix = () => {
  const notes = loadNotes();
  return 'You are the quick-ask sidekick (JARVIS-style) shown in a small bubble beside the user\'s cursor. Answer in one to four short sentences unless asked for more. '
    + (notes.length ? 'What you remember about the user:\n' + notes.map((n) => '- ' + n).join('\n') + '\n' : '')
    + 'If the user states a lasting preference or fact, or says "remember", append one short "- " bullet to data/memory.md. The question: ';
};
const QUICK = path.join(DATA, 'quick.json');
function quickChat() { const q = readJSON(QUICK, {}); if (q.chat && loadChat(q.chat)) return q.chat; const c = newChat('quick ask'); writeJSON(QUICK, { chat: c.id }); return c.id; }
// "Allow" on a card: run again with exactly that one action permitted.
function approve(chatId, msgId, allow) {
  const c = loadChat(chatId), m = c?.messages.find((x) => x.id === msgId && x.ask);
  if (!m || m.ask.status !== 'pending') return 'no such request';
  if (allow && ai) return 'Claude is working, try again in a moment';
  m.ask.status = allow ? 'allowed' : 'denied'; saveChat(c);
  broadcast({ type: 'ai', chat: chatId, kind: 'asked', id: msgId, status: m.ask.status });
  if (!allow) return null;
  const { tool, input } = m.ask, arg = input.command || input.file_path || input.url || '';
  const rule = /^[A-Za-z_]+$/.test(tool) ? (arg ? `${tool}(${String(arg).replace(/[()\r\n]/g, '')})` : tool) : null;
  if (!rule) return 'unsupported request';
  runClaude(`I approved this: ${tool} ${String(arg).slice(0, 300)}. Please go ahead and continue what you were doing.`, chatId, { allow: rule, silentUser: true });
  return null;
}

// ---------- routines: a prompt that runs by itself (data/routines.json) ----------
const ROUTINES = path.join(DATA, 'routines.json');
const loadRoutines = () => { const r = readJSON(ROUTINES, []); return Array.isArray(r) ? r : []; };
function nextRun(r, from = Date.now()) {
  const s = r.schedule || {};
  if (s.type === 'once') return s.at && Date.parse(s.at) > from ? Date.parse(s.at) : null;
  if (s.type === 'interval') return from + Math.max(5, Number(s.every) || 60) * 6e4;
  const [h, m] = String(s.time || '08:00').split(':').map(Number), days = Array.isArray(s.days) && s.days.length ? s.days : [0, 1, 2, 3, 4, 5, 6];
  for (let i = 0; i < 8; i++) { const d = new Date(from); d.setDate(d.getDate() + i); d.setHours(h || 0, m || 0, 0, 0); if (d.getTime() > from && days.includes(d.getDay())) return d.getTime(); }
  return null;
}
function cleanRoutine(r) {
  const s = r.schedule || {}, type = ['once', 'interval', 'daily'].includes(s.type) ? s.type : 'daily';
  const out = { id: safeId(r.id) ? r.id : uid(), name: String(r.name || 'routine').slice(0, 80), prompt: String(r.prompt || '').slice(0, 4000), enabled: r.enabled !== false, chat: safeId(r.chat) ? r.chat : '', last: Number(r.last) || 0,
    schedule: { type, time: /^\d{1,2}:\d{2}$/.test(s.time || '') ? s.time : '08:00', days: (Array.isArray(s.days) ? s.days : []).map(Number).filter((d) => d >= 0 && d <= 6), every: Math.min(10080, Math.max(5, Number(s.every) || 60)), at: s.at && !isNaN(Date.parse(s.at)) ? new Date(s.at).toISOString() : '' } };
  out.next = out.enabled ? nextRun(out) : null; return out;
}
function runRoutine(r) {
  if (ai) return false;
  let chat = r.chat && loadChat(r.chat) ? r.chat : null;
  if (!chat) { chat = newChat('routine: ' + r.name).id; r.chat = chat; }
  return runClaude(r.prompt, chat, { routine: r.id });
}
setInterval(() => conn.refreshAll().catch(() => {}), 5 * 60 * 1000); setTimeout(() => conn.refreshAll().catch(() => {}), 5000); setTimeout(() => conn.warmIcons(), 3000); // keep sign-ins fresh
setInterval(() => {
  const list = loadRoutines(), now = Date.now(); let changed = false;
  for (const r of list) {
    if (!r.enabled || !r.next || r.next > now || ai) continue;
    if (now - r.next < 12 * 36e5 && !runRoutine(r)) continue; // busy: try again next tick
    r.last = now; r.next = nextRun(r, now); if (!r.next && r.schedule?.type === 'once') r.enabled = false; changed = true; break;
  }
  if (changed) { writeJSON(ROUTINES, list); broadcast({ type: 'routines' }); }
}, 30000);

// ---------- memory: notes Claude keeps (data/memory.md, a plain bullet list you can edit) ----------
const MEMORY = path.join(DATA, 'memory.md');
const loadNotes = (file = MEMORY) => { try { return fs.readFileSync(file, 'utf8').split('\n').filter((l) => /^\s*[-*]\s+\S/.test(l)).map((l) => l.replace(/^\s*[-*]\s+/, '').trim()); } catch { return []; } };
const saveNotes = (notes, file = MEMORY) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, (file === MEMORY ? '# Notes about the user\n\nPlane keeps these between chats. Read them first; add a bullet when you learn a lasting preference.\n\n' : '# What this chat remembers\n\nOne bullet per note. Plane shows these in the chat\'s profile.\n\n') + notes.map((n) => '- ' + n.replace(/\s+/g, ' ')).join('\n') + '\n'); };

// ---------- routes ----------
async function api(req, res, url) {
  const p = url.pathname;
  if (p === '/api/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write('retry: 1000\n\n');
    clients.add(res); req.on('close', () => clients.delete(res));
    return;
  }
  if (p === '/api/info' && req.method === 'GET') return send(res, 200, { root: ROOT, port: PORT, claude: process.env.CLAUDE_BIN || 'claude', ...loadSettings(), models: MODELS, permissions: PERMISSIONS, busy: !!ai });
  if (p === '/api/settings' && req.method === 'PUT') {
    const b = await body(req), cur = loadSettings();
    const next = { model: 'model' in b ? b.model : cur.model, permission: 'permission' in b ? b.permission : cur.permission };
    if (!validModel(next.model) || !PERMISSIONS.includes(next.permission)) return send(res, 400, { error: 'unsupported value' });
    writeJSON(SETTINGS, next); return send(res, 200, next);
  }
  if (p === '/api/chats' && req.method === 'GET') return send(res, 200, { chats: listChats(), busy: ai ? ai.chat : null });
  if (p === '/api/chats' && req.method === 'POST') return send(res, 200, newChat());
  const ch = p.match(/^\/api\/chats\/([^/]+)$/);
  if (ch) {
    const c = loadChat(ch[1]); if (!c) return send(res, 404, { error: 'no such chat' });
    if (req.method === 'GET') return send(res, 200, { ...c, busy: ai?.chat === c.id });
    if (req.method === 'PUT') { const b = await body(req); if (typeof b.title === 'string' && b.title.trim()) c.title = b.title.trim().slice(0, 60); if ('model' in b) { if (!validModel(b.model)) return send(res, 400, { error: 'unsupported model' }); c.model = b.model; } if ('backup' in b) { if (!validModel(b.backup)) return send(res, 400, { error: 'unsupported model' }); c.backup = b.backup; } if (typeof b.instructions === 'string') c.instructions = b.instructions.trim().slice(0, 2000); for (const k of ['pinned', 'unread', 'archived']) if (typeof b[k] === 'boolean') c[k] = b[k]; if (Array.isArray(b.skills)) c.skills = b.skills.filter((k) => typeof k === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(k)).slice(0, 30); saveChat(c, false); /* settings and flags do not move the chat up the list */ return send(res, 200, { ok: true, model: c.model }); }
    if (req.method === 'DELETE') { if (ai?.chat === c.id) return send(res, 409, { error: 'Claude is working in this chat' }); fs.rmSync(chatFile(c.id), { force: true }); fs.rmSync(chatMemFile(c.id), { force: true }); const rl = loadRoutines(), kept = rl.filter((r) => r.chat !== c.id); if (kept.length !== rl.length) { writeJSON(ROUTINES, kept); broadcast({ type: 'routines' }); } return send(res, 200, { ok: true }); }
  }
  const cf = p.match(/^\/api\/chats\/([^/]+)\/files$/);
  if (cf && req.method === 'GET') { const c = loadChat(cf[1]); if (!c) return send(res, 404, { error: 'no such chat' }); return send(res, 200, chatFiles(c)); }
  if (p === '/api/file' && req.method === 'GET') { const f = projectFile(url.searchParams.get('path')); if (!f) return send(res, 404, { error: 'not available' }); const st = fs.statSync(f.abs); if (st.size > 1024 * 1024) return send(res, 413, { error: 'too big to show' }); return send(res, 200, { path: f.rel, size: st.size, mtime: st.mtimeMs, text: fs.readFileSync(f.abs, 'utf8') }); }
  if (p === '/api/file' && req.method === 'PUT') { if (!conn.fromThisApp(req, PORT)) return send(res, 403, { error: 'Only from the Plane window.' }); const b = await body(req); const f = projectFile(b.path); if (!f || typeof b.text !== 'string' || b.text.length > 1024 * 1024) return send(res, 400, { error: 'not available' }); fs.writeFileSync(f.abs, b.text); return send(res, 200, { ok: true }); }
  const cx = p.match(/^\/api\/chats\/([^/]+)\/(usage|clear)$/);
  if (cx) {
    const c = loadChat(cx[1]); if (!c) return send(res, 404, { error: 'no such chat' });
    if (cx[2] === 'usage' && req.method === 'GET') { const week = Date.now() - 7 * 864e5, mine = readJSON(USAGE, []).filter((r) => r.chat === c.id); const wk = mine.filter((r) => r.t >= week); const allWk = readJSON(USAGE, []).filter((r) => r.t >= week); return send(res, 200, { week: { runs: wk.length, cost: wk.reduce((a, r) => a + r.cost, 0) }, all: { runs: mine.length, cost: mine.reduce((a, r) => a + r.cost, 0) }, everyone: { runs: allWk.length, cost: allWk.reduce((a, r) => a + r.cost, 0) } }); }
    if (cx[2] === 'clear' && req.method === 'POST') { if (ai?.chat === c.id) return send(res, 409, { error: 'Claude is working in this chat' }); c.messages = []; c.session = ''; saveChat(c); return send(res, 200, { ok: true }); }
  }
  const cm = p.match(/^\/api\/chats\/([^/]+)\/memory$/);
  if (cm) {
    if (!loadChat(cm[1])) return send(res, 404, { error: 'no such chat' });
    if (req.method === 'GET') return send(res, 200, { notes: loadNotes(chatMemFile(cm[1])) });
    if (req.method === 'PUT') { const b = await body(req); saveNotes((Array.isArray(b.notes) ? b.notes : []).map((n) => String(n).trim().slice(0, 500)).filter(Boolean).slice(0, 200), chatMemFile(cm[1])); return send(res, 200, { notes: loadNotes(chatMemFile(cm[1])) }); }
  }
  if (p === '/api/routines' && req.method === 'GET') return send(res, 200, loadRoutines());
  if (p === '/api/routines' && req.method === 'PUT') { const b = await body(req); const list = (Array.isArray(b) ? b : []).slice(0, 50).map(cleanRoutine); writeJSON(ROUTINES, list); broadcast({ type: 'routines' }); return send(res, 200, list); }
  const rr = p.match(/^\/api\/routines\/([^/]+)\/run$/);
  if (rr && req.method === 'POST') { const list = loadRoutines(), r = list.find((x) => x.id === rr[1]); if (!r) return send(res, 404, { error: 'no such routine' }); if (!runRoutine(r)) return send(res, 409, { error: 'Claude is already working' }); r.last = Date.now(); writeJSON(ROUTINES, list); return send(res, 200, { chat: r.chat }); }
  if (p === '/api/skills' && req.method === 'GET') return send(res, 200, loadSkills());
  if (p === '/api/skills' && req.method === 'PUT') { const b = await body(req); const seen = new Set(), list = (Array.isArray(b) ? b : []).map(cleanSkill).filter((k) => k && !seen.has(k.id) && seen.add(k.id)).slice(0, 50); writeJSON(SKILLS, list); broadcast({ type: 'skills' }); return send(res, 200, list); }
  if (p === '/api/providers' && req.method === 'GET') return send(res, 200, await providerStatus());
  { const m = p.match(/^\/api\/providers\/(codex|gemini|claude)\/(install|signin)$/); if (m && req.method === 'POST') {
    if (!conn.fromThisApp(req, PORT)) return send(res, 403, { error: 'Only from the Plane window.' });
    const ok = m[2] === 'install' ? installProvider(m[1]) : signInProvider(m[1]); return send(res, ok ? 200 : 409, ok ? { ok: true } : { error: 'Already installing' }); } }
  if (p === '/api/quick' && req.method === 'GET') return send(res, 200, { chat: quickChat() });
  if (p === '/api/site-icon' && req.method === 'GET') { const host = String(req.headers.host || '').replace(/:\d+$/, ''); if (!['127.0.0.1', 'localhost'].includes(host)) return send(res, 403, { error: 'no' }); const ic = await conn.siteIcon(url.searchParams.get('domain')); if (!ic) return send(res, 404, { error: 'no icon' }); res.writeHead(200, { 'content-type': ic.type, 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }); return res.end(ic.body); }
  if (p === '/api/oauth/callback' && req.method === 'GET') { const html = await conn.finishSignIn(url.searchParams.get('state') || '', url.searchParams.get('code') || '', url.searchParams.get('error') || ''); res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return res.end(html); }
  if (p === '/api/connections/connect' && req.method === 'POST') { if (!conn.fromThisApp(req, PORT)) return send(res, 403, { error: 'Connections can only be changed from the Plane window.' }); const b = await body(req); const r = await conn.connectRemote(String(b.app || '')); broadcast({ type: 'connections' }); return send(res, r.error && !r.server ? 400 : 200, r); }
  { const m = p.match(/^\/api\/connections\/([a-z0-9]+)\/signin$/); if (m && req.method === 'POST') { if (!conn.fromThisApp(req, PORT)) return send(res, 403, { error: 'Connections can only be changed from the Plane window.' }); const r = await conn.beginSignIn(m[1]); broadcast({ type: 'connections' }); return send(res, r.error ? 400 : 200, r); } }
  // ---- connected apps (MCP servers). Changes are accepted only from this app's own page. ----
  if (p === '/api/connections' && req.method === 'GET') return send(res, 200, { catalog: conn.unifiedCatalog(), servers: conn.list() });
  if (p.startsWith('/api/connections') && req.method !== 'GET' && !conn.fromThisApp(req, PORT)) return send(res, 403, { error: 'Connections can only be changed from the Plane window.' });
  if (p === '/api/connections/parse' && req.method === 'POST') { const b = await body(req); return send(res, 200, conn.parse(b.text)); }
  if (p === '/api/connections/app' && req.method === 'POST') { const b = await body(req); const r = await conn.connectApp(String(b.app || ''), b.values); if (r.error) return send(res, 400, r); broadcast({ type: 'connections' }); return send(res, 200, r); }
  if (p === '/api/connections' && req.method === 'POST') { const b = await body(req); let def; if (b.text) { const r = conn.parse(b.text); if (r.error) return send(res, 400, r); def = r.def; for (const [k, v] of Object.entries(b.headers || {})) if (String(v)) def.headers[k] = String(v); for (const [k, v] of Object.entries(b.env || {})) if (String(v)) def.env[k] = String(v); if (b.name) def.name = String(b.name); } else def = b;
    const r = await conn.addCustom({ name: String(def.name || 'server'), kind: def.kind === 'stdio' ? 'stdio' : 'http', url: String(def.url || ''), command: String(def.command || ''), args: Array.isArray(def.args) ? def.args.map(String) : [], headers: def.headers || {}, env: def.env || {} }); if (r.error) return send(res, 400, r); broadcast({ type: 'connections' }); return send(res, 200, r); }
  { const m = p.match(/^\/api\/connections\/([a-z0-9]+)(\/test)?$/); if (m) {
    const id = m[1];
    if (m[2] && req.method === 'POST') { const v = await conn.applyTest(id); broadcast({ type: 'connections' }); return v ? send(res, 200, { server: v }) : send(res, 404, { error: 'Not found' }); }
    if (req.method === 'PUT') { const b = await body(req); if (b.headers || b.env) conn.setKeys(id, b); const v = b.enabled === undefined && !(b.headers || b.env) ? conn.list().find((x) => x.id === id) : b.enabled === false ? await conn.toggle(id, false) : await conn.toggle(id, true); broadcast({ type: 'connections' }); return v ? send(res, 200, { server: v }) : send(res, 404, { error: 'Not found' }); }
    if (req.method === 'DELETE') { const ok = conn.remove(id); broadcast({ type: 'connections' }); return send(res, ok ? 200 : 404, { ok }); } } }
  if (p === '/api/memory' && req.method === 'GET') return send(res, 200, { notes: loadNotes() });
  if (p === '/api/memory' && req.method === 'PUT') { const b = await body(req); saveNotes((Array.isArray(b.notes) ? b.notes : []).map((n) => String(n).trim().slice(0, 500)).filter(Boolean).slice(0, 200)); return send(res, 200, { notes: loadNotes() }); }
  if (p === '/api/usage' && req.method === 'GET') return send(res, 200, usageSummary());
  if (p === '/api/plan-usage' && req.method === 'GET') return send(res, 200, await planUsage(url.searchParams.get('fresh') === '1'));
  if (p === '/api/widgets' && req.method === 'GET') return send(res, 200, listWidgets());
  // the board of one workspace: ?ws=<id> (the one the window has open), else the active one
  const wsId = url.searchParams.get('ws') || ws.activeId();
  if (p === '/api/board' && req.method === 'GET') return send(res, 200, loadBoard(wsId));
  if (p === '/api/board' && req.method === 'PUT') { saveBoard(await body(req), wsId); return send(res, 200, { ok: true }); }
  // just where you are looking (new widgets land in the middle of it); never touches the items, so it cannot undo a spawn
  if (p === '/api/board/view' && req.method === 'PUT') { const v = await body(req), b = loadBoard(wsId); if ([v.x, v.y, v.z].every(Number.isFinite)) { b.view = { x: v.x, y: v.y, z: v.z }; saveBoard(b, wsId); } return send(res, 200, { ok: true }); }

  // Add an instance of a widget to the board (used by Claude Code and by the UI).
  if (p === '/api/spawn' && req.method === 'POST') {
    const b = await body(req);
    const def = listWidgets().find((w) => w.id === b.type);
    if (!def) return send(res, 404, { error: `unknown widget "${b.type}"` });
    const board = loadBoard();
    const v = board.view || { x: 0, y: 0, z: 1 };
    const w = b.w || def.w, h = b.h || def.h;
    const cx = (-v.x + 600) / v.z, cy = (-v.y + 380) / v.z; // roughly the middle of the screen
    const item = { id: uid(), type: def.id, x: Math.round(b.x ?? cx - w / 2), y: Math.round(b.y ?? cy - h / 2), w, h, z: Math.max(0, ...board.items.map((i) => i.z || 0)) + 1, ...(b.x == null && b.y == null ? { auto: true } : {}) };
    board.items.push(item); saveBoard(board);
    broadcast({ type: 'board' });
    return send(res, 200, item);
  }

  const pk = p.match(/^\/api\/pack\/([^/]+)$/);
  if (pk && req.method === 'GET') {
    if (!safeId(pk[1]) || !fs.existsSync(path.join(WIDGETS, pk[1]))) return send(res, 404, { error: 'no such widget' });
    res.writeHead(200, { 'content-type': 'application/json', 'content-disposition': `attachment; filename="${pk[1]}.plane"`, 'cache-control': 'no-store' });
    return res.end(JSON.stringify(packWidget(pk[1])));
  }
  if (p === '/api/install' && req.method === 'POST') {
    try { const id = installPackage(await body(req)); return send(res, 200, { id }); } catch (e) { return send(res, 400, { error: e.message }); }
  }

  const m = p.match(/^\/api\/store\/([^/]+)$/);
  if (m) {
    if (!safeId(m[1])) return send(res, 400, { error: 'bad id' });
    // a widget's saved data; for a widget in an incognito workspace it is sealed inside that workspace
    if (req.method === 'GET') return send(res, 200, ws.readStore(m[1], url.searchParams.get('ws')));
    if (req.method === 'PUT' || req.method === 'POST') { ws.writeStore(m[1], await body(req), url.searchParams.get('ws')); return send(res, 200, { ok: true }); } // POST = sendBeacon on unload
  }

  if (p === '/api/ai' && req.method === 'POST') {
    const { prompt, chat, quick } = await body(req);
    if (!prompt || !String(prompt).trim()) return send(res, 400, { error: 'empty prompt' });
    if (!loadChat(chat)) return send(res, 404, { error: 'no such chat' });
    return runClaude(String(prompt), chat, { quick: !!quick }) ? send(res, 202, { ok: true }) : send(res, 409, { error: 'Claude is already working' });
  }
  if (p === '/api/ai/stop' && req.method === 'POST') { if (ai) spawn('taskkill', ['/pid', String(ai.child.pid), '/T', '/F'], { windowsHide: true }); return send(res, 200, { ok: true }); }
  if (p === '/api/ai/approve' && req.method === 'POST') { const b = await body(req); const err = approve(b.chat, b.id, !!b.allow); return err ? send(res, 409, { error: err }) : send(res, 200, { ok: true }); }
  return send(res, 404, { error: 'not found' });
}

function serveFile(res, root, rel) {
  const file = path.resolve(root, '.' + path.sep + decodeURIComponent(rel));
  if (!file.startsWith(root + path.sep) && file !== root) return send(res, 403, 'forbidden', 'text/plain');
  let target = file;
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
  if (!fs.existsSync(target)) return send(res, 404, 'not found', 'text/plain');
  send(res, 200, fs.readFileSync(target), MIME[path.extname(target).toLowerCase()] || 'application/octet-stream');
}

// ---------- the drawing layer (tldraw): its document, and the pictures and videos you drop on the canvas ----------
const MEDIA_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/ogg': 'ogv' };
const MEDIA_MIME = Object.fromEntries(Object.entries(MEDIA_TYPES).map(([m, e]) => [e, m]));
const MEDIA_NAME = /^[a-z0-9]{6,24}\.(png|jpg|gif|webp|avif|svg|bmp|mp4|webm|mov|ogv)$/;
const MAX_MEDIA = 1024 * 1024 * 1024; // 1 GB a file
async function canvasRoute(req, res, p, url) {
  const wsId = url.searchParams.get('ws') || ws.activeId();
  if (p === '/api/canvas' && req.method === 'GET') return send(res, 200, ws.readCanvas(wsId)), true;
  if (p === '/api/canvas' && req.method === 'PUT') {
    if (!conn.fromThisApp(req, PORT)) return send(res, 403, { error: 'Only from the Plane window.' }), true;
    const raw = await new Promise((ok) => { const parts = []; let n = 0; req.on('data', (d) => { n += d.length; if (n > 100e6) req.destroy(); else parts.push(d); }); req.on('end', () => ok(Buffer.concat(parts).toString('utf8'))); });
    try { const j = JSON.parse(raw); if (!j || typeof j !== 'object') throw 0; } catch { return send(res, 400, { error: 'not a canvas' }), true; }
    ws.writeCanvas(wsId, raw);
    return send(res, 200, { ok: true }), true;
  }
  if (p === '/api/media' && req.method === 'POST') {
    // the bytes of one picture or video, streamed to data/media under a random name; only images and videos are taken
    if (!conn.fromThisApp(req, PORT)) return send(res, 403, { error: 'Only from the Plane window.' }), true;
    const ext = MEDIA_TYPES[String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()];
    if (!ext) return send(res, 415, { error: 'Only pictures and videos can go on the canvas.' }), true;
    return send(res, 200, { src: await ws.saveMedia(wsId, req, ext, MAX_MEDIA) }), true; // encrypted on the way in for an incognito workspace
  }
  return false;
}
// ---------- workspaces ----------
async function workspaceRoute(req, res, p) {
  if (p === '/api/workspaces' && req.method === 'GET') return send(res, 200, ws.list()), true;
  if (!conn.fromThisApp(req, PORT)) return send(res, 403, { error: 'Workspaces can only be changed from the Plane window.' }), true;
  const done = (extra) => { broadcast({ type: 'workspaces' }); send(res, 200, { ...ws.list(), ...extra }); return true; };
  if (p === '/api/workspaces' && req.method === 'POST') { const b = await body(req); const w = ws.create(b.name, true); broadcast({ type: 'board' }); return done({ created: w.id }); }
  const m = p.match(/^\/api\/workspaces\/([a-z0-9]{1,24})(?:\/(open|lock|unlock|incognito|normal))?$/);
  if (!m) return send(res, 404, { error: 'not found' }), true;
  const [, id, act] = m, b = req.method === 'GET' ? {} : await body(req).catch(() => ({}));
  const pw = typeof b.password === 'string' ? b.password.slice(0, 512) : '';
  if (!act && req.method === 'PATCH') { ws.rename(id, b.name); return done(); }
  if (!act && req.method === 'DELETE') { ws.remove(id); broadcast({ type: 'board' }); return done(); }
  if (req.method !== 'POST') return send(res, 405, { error: 'method' }), true;
  if (act === 'unlock') { await ws.unlock(id, pw); if (b.open) ws.setActive(id); broadcast({ type: 'board' }); return done(); }
  if (act === 'open') { ws.setActive(id); broadcast({ type: 'board' }); return done(); }
  if (act === 'lock') { ws.lock(id); broadcast({ type: 'board' }); return done(); }
  if (act === 'incognito') { await ws.makeIncognito(id, pw); return done(); }
  if (act === 'normal') { await ws.makeNormal(id, pw); broadcast({ type: 'board' }); return done(); }
  return false;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/media/')) return ws.serveMedia(req, res, url.pathname.slice('/media/'.length), MEDIA_MIME);
    if (url.pathname.startsWith('/api/workspaces') && await workspaceRoute(req, res, url.pathname)) return;
    if (url.pathname.startsWith('/api/') && await canvasRoute(req, res, url.pathname, url)) return;
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/widgets/')) return serveFile(res, WIDGETS, url.pathname.slice('/widgets/'.length));
    return serveFile(res, CLIENT, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
  } catch (e) { if (res.headersSent) return res.destroy(); send(res, e.status || 500, { error: e.status ? e.message : String(e) }); }
});
// `ready` resolves once something serves PORT: this process, or an already-running Plane (so the desktop app can attach to it).
const ready = new Promise((resolve) => {
  server.once('error', (e) => { if (e.code === 'EADDRINUSE') { console.log(`Plane already running on :${PORT}, attaching`); resolve(PORT); } else throw e; });
  server.listen(PORT, '127.0.0.1', () => { console.log(`Plane running → http://localhost:${PORT}`); resolve(PORT); });
});
module.exports = { PORT, ready };

// ---------- live reload ----------
const debounce = (fn, ms = 120) => { const t = {}; return (k, ...a) => { clearTimeout(t[k]); t[k] = setTimeout(() => fn(k, ...a), ms); }; };
const widgetChanged = debounce((id) => { broadcast({ type: 'widget', id }); broadcast({ type: 'catalog' }); });
const appChanged = debounce(() => broadcast({ type: 'app' }));
const modChanged = debounce((id) => broadcast({ type: 'mod', id })); // the page reloads so the mod starts again
try {
  fs.watch(WIDGETS, { recursive: true }, (_e, f) => { if (!f) return; const id = f.split(/[\\/]/)[0]; widgetChanged(id); if (/[\\/]mod\.js$/.test(f)) modChanged(id); });
  fs.watch(CLIENT, { recursive: true }, (_e, f) => { if (f) appChanged('app'); });
} catch (e) { console.warn('file watching unavailable:', e.message); }
