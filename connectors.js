'use strict';
// Connected apps for Plane. Everything is an MCP server that Claude Code can call:
//   - apps you connect with a token (GitHub, Linear, Notion, Stripe, Slack), checked live before they are saved,
//   - any MCP server you paste in (a link, a `claude mcp add` line, an npx line, or an mcpServers block).
// Tokens stay on this machine: sealed with AES-256-GCM in data/connections.json (key in data/connections.key), and never sent
// back to the page. Each run of Claude gets a short-lived MCP config file built from the servers that are switched on.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const https = require('https');
const dns = require('dns');
const net = require('net');

module.exports = function connectors({ DATA, uid, PORT = 4747, notify = () => {} }) {
  const FILE = path.join(DATA, 'connections.json'), KEYFILE = path.join(DATA, 'connections.key');

  // ---------- sealing ----------
  const key = () => {
    try { const k = fs.readFileSync(KEYFILE); if (k.length === 32) return k; } catch {}
    const k = crypto.randomBytes(32); fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(KEYFILE, k, { mode: 0o600 }); return k;
  };
  const seal = (obj) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv), enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64'); };
  const unseal = (s) => { try { const b = Buffer.from(String(s || ''), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')); } catch { return { headers: {}, env: {} }; } };

  // ---------- storage ----------
  const load = () => { try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); return Array.isArray(j.servers) ? j.servers : []; } catch { return []; } };
  const save = (servers) => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify({ servers }, null, 2), { mode: 0o600 }); };
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'server';
  const uniqueName = (servers, base, except) => { let n = slug(base), i = 2; while (servers.some((s) => s.name === n && s.id !== except)) n = slug(base) + '-' + i++; return n; };
  // what the page may see: names of keys, never their values
  const view = (s) => { const sec = unseal(s.sealed); return { id: s.id, name: s.name, app: s.app || '', kind: s.kind, url: s.url || '', command: s.command || '', args: s.args || [], headers: Object.keys(sec.headers || {}), env: Object.keys(sec.env || {}), enabled: !!s.enabled, status: s.status || 'untested', tools: s.tools || 0, toolNames: s.toolNames || [], domain: s.domain || '', auth: s.auth || (sec.oauth ? 'oauth' : s.kind === 'http' ? 'custom' : 'custom'), signedIn: !!sec.oauth?.access, error: s.error || '', at: s.at || 0 }; };

  // ---------- the apps you can connect with a token ----------
  const UA = { 'user-agent': 'plane' };
  const CATALOG = [
    { id: 'github', name: 'GitHub', blurb: 'Repos, issues and pull requests.', fields: [{ key: 'token', label: 'Personal access token', hint: 'ghp_… or github_pat_…' }],
      steps: ['Open github.com/settings/tokens and choose Generate new token.', 'Give it the repo access you want Claude to have.', 'Copy the token and paste it here.'], link: 'https://github.com/settings/tokens',
      build: (v) => ({ kind: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: 'Bearer ' + v.token } }),
      check: async (v) => { const r = await fetch('https://api.github.com/user', { headers: { ...UA, authorization: 'Bearer ' + v.token, accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('GitHub did not accept that token (HTTP ' + r.status + ').'); return 'signed in as ' + ((await r.json()).login || 'GitHub'); } },
    { id: 'linear', name: 'Linear', blurb: 'Issues, projects and cycles.', fields: [{ key: 'token', label: 'Personal API key', hint: 'lin_api_…' }],
      steps: ['Open Linear, then Settings, then Account, then Security & access.', 'Under Personal API keys, create a key.', 'Copy it and paste it here.'], link: 'https://linear.app/settings/account/security',
      build: (v) => ({ kind: 'http', url: 'https://mcp.linear.app/mcp', headers: { Authorization: 'Bearer ' + v.token } }),
      check: async (v) => { const r = await fetch('https://api.linear.app/graphql', { method: 'POST', headers: { ...UA, 'content-type': 'application/json', authorization: v.token }, body: JSON.stringify({ query: '{ viewer { name } }' }), signal: AbortSignal.timeout(15000) }); const j = await r.json().catch(() => ({})); if (!r.ok || !j.data?.viewer) throw new Error('Linear did not accept that key.'); return 'signed in as ' + j.data.viewer.name; } },
    { id: 'notion', name: 'Notion', blurb: 'Pages and databases you share with it.', fields: [{ key: 'token', label: 'Internal integration secret', hint: 'ntn_… or secret_…' }],
      steps: ['Open notion.so/profile/integrations and create an internal integration.', 'Copy its secret, and share the pages you want Claude to reach with that integration.', 'Paste the secret here.'], link: 'https://www.notion.so/profile/integrations',
      build: (v) => ({ kind: 'stdio', command: 'npx', args: ['-y', '@notionhq/notion-mcp-server'], env: { NOTION_TOKEN: v.token } }),
      check: async (v) => { const r = await fetch('https://api.notion.com/v1/users/me', { headers: { ...UA, authorization: 'Bearer ' + v.token, 'notion-version': '2022-06-28' }, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('Notion did not accept that secret (HTTP ' + r.status + ').'); return 'signed in as ' + ((await r.json()).name || 'Notion'); } },
    { id: 'stripe', name: 'Stripe', blurb: 'Customers, payments and products.', fields: [{ key: 'token', label: 'Restricted API key', hint: 'rk_… (use a restricted key, not your secret key)' }],
      steps: ['Open dashboard.stripe.com/apikeys and create a restricted key.', 'Allow only what Claude should touch; read-only is a good start.', 'Copy the key and paste it here.'], link: 'https://dashboard.stripe.com/apikeys',
      build: (v) => ({ kind: 'http', url: 'https://mcp.stripe.com', headers: { Authorization: 'Bearer ' + v.token } }),
      check: async (v) => { const r = await fetch('https://api.stripe.com/v1/balance', { headers: { ...UA, authorization: 'Bearer ' + v.token }, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('Stripe did not accept that key (HTTP ' + r.status + ').'); return 'key accepted'; } },
    { id: 'slack', name: 'Slack', blurb: 'Read and post in channels the bot is in.', fields: [{ key: 'token', label: 'Bot token', hint: 'xoxb-…' }, { key: 'team', label: 'Workspace ID', hint: 'T0123456789' }],
      steps: ['Create a Slack app at api.slack.com/apps and add the bot scopes you want (channels:read, chat:write, …).', 'Install it to your workspace and copy the Bot User OAuth Token.', 'Paste the token and your workspace (team) ID here.'], link: 'https://api.slack.com/apps',
      build: (v) => ({ kind: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-slack'], env: { SLACK_BOT_TOKEN: v.token, SLACK_TEAM_ID: v.team } }),
      check: async (v) => { const r = await fetch('https://slack.com/api/auth.test', { method: 'POST', headers: { ...UA, authorization: 'Bearer ' + v.token }, signal: AbortSignal.timeout(15000) }); const j = await r.json().catch(() => ({})); if (!j.ok) throw new Error('Slack did not accept that token' + (j.error ? ' (' + j.error + ')' : '') + '.'); return 'connected to ' + (j.team || 'Slack'); } },
  ];
  const catalogView = () => CATALOG.map(({ id, name, blurb, fields, steps, link }) => ({ id, name, blurb, fields, steps, link }));

  // ---------- a small MCP client, to try a server and count its tools ----------
  const INIT = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'plane', version: '1.0.0' } } };
  const parseBody = (text, ct) => {
    if (/event-stream/.test(ct || '')) { let out = null; for (const l of text.split(/\r?\n/)) if (l.startsWith('data:')) { try { const j = JSON.parse(l.slice(5)); if (j.id !== undefined || j.result || j.error) out = j; } catch {} } return out; }
    try { return JSON.parse(text); } catch { return null; }
  };
  async function testHttp(s, sec) {
    const base = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(sec.headers || {}), ...(sec.oauth?.access ? { Authorization: 'Bearer ' + sec.oauth.access } : {}) };
    const post = (body, extra) => fetch(s.url, { method: 'POST', headers: { ...base, ...extra }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const r = await post(INIT);
    if (r.status === 401 || r.status === 403) { const e = new Error('It refused the keys (HTTP ' + r.status + ').'); e.auth = true; throw e; }
    if (!r.ok) throw new Error('It answered HTTP ' + r.status + '.');
    const sid = r.headers.get('mcp-session-id'), j = parseBody(await r.text(), r.headers.get('content-type'));
    if (!j || j.error || !j.result) throw new Error('It did not complete the MCP handshake.');
    const extra = sid ? { 'mcp-session-id': sid, 'mcp-protocol-version': j.result.protocolVersion || '2025-03-26' } : { 'mcp-protocol-version': j.result.protocolVersion || '2025-03-26' };
    await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, extra).then((x) => x.text()).catch(() => {});
    const t = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, extra), tj = parseBody(await t.text(), t.headers.get('content-type'));
    if (sid) fetch(s.url, { method: 'DELETE', headers: { ...base, ...extra }, signal: AbortSignal.timeout(5000) }).catch(() => {});
    return Array.isArray(tj?.result?.tools) ? tj.result.tools.map((x) => String(x.name || '').slice(0, 80)).filter(Boolean) : [];
  }
  function testStdio(s, sec) {
    return new Promise((resolve, reject) => {
      const win = process.platform === 'win32';
      const quote = (a) => (win ? '"' + String(a).replace(/"/g, '\\"') + '"' : a);
      let child;
      try { child = spawn(win ? quote(s.command) : s.command, (s.args || []).map(quote), { shell: win, windowsHide: true, env: { ...process.env, ...(sec.env || {}) } }); } catch (e) { return reject(new Error('Could not start it: ' + e.message)); }
      let buf = '', err = '', done = false, tools = [];
      const finish = (e, n) => { if (done) return; done = true; clearTimeout(timer); try { if (win && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }); else child.kill(); } catch {} e ? reject(e) : resolve(n); };
      const timer = setTimeout(() => finish(new Error('It did not answer in time' + (err ? ': ' + err.trim().slice(-160) : '.'))), 60000);
      const send = (o) => { try { child.stdin.write(JSON.stringify(o) + '\n'); } catch {} };
      child.on('error', (e) => finish(new Error('Could not start it: ' + e.message)));
      child.on('exit', (c) => finish(new Error('It stopped (code ' + c + ')' + (err ? ': ' + err.trim().slice(-160) : '.'))));
      child.stderr.on('data', (d) => { err += d; err = err.slice(-600); });
      child.stdout.on('data', (d) => {
        buf += d; const lines = buf.split('\n'); buf = lines.pop();
        for (const l of lines) { let j; try { j = JSON.parse(l); } catch { continue; }
          if (j.id === 1) { if (j.error) return finish(new Error('It did not complete the MCP handshake.')); send({ jsonrpc: '2.0', method: 'notifications/initialized' }); send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }); }
          if (j.id === 2) { tools = Array.isArray(j.result?.tools) ? j.result.tools.map((x) => String(x.name || '').slice(0, 80)).filter(Boolean) : []; finish(null, tools); } }
      });
      send(INIT);
    });
  }
  async function probe(s) {
    const sec = unseal(s.sealed);
    try { const n = s.kind === 'http' ? await testHttp(s, sec) : await testStdio(s, sec); return { ok: true, tools: n.length, names: n }; }
    catch (e) { return { ok: false, error: String(e.message || e).slice(0, 300), auth: !!e.auth }; }
  }

// ---------- the network, kept to public addresses ----------
  // Anything a vendor's metadata tells us to fetch (sign-in pages, registration, tokens, icons) goes through here: only public
  // addresses, https, and the socket is pinned to the address that was checked, so a server cannot aim Plane at your own network.
  const isPublicIp = (ip) => {
    if (net.isIPv4(ip)) { const [a, b] = ip.split('.').map(Number); return !(a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || a >= 224); }
    if (net.isIPv6(ip)) { const x = ip.toLowerCase(); if (x === '::1' || x === '::') return false; const m = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); if (m) return isPublicIp(m[1]); return !(x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe8') || x.startsWith('fe9') || x.startsWith('fea') || x.startsWith('feb')); }
    return false;
  };
  const guardedLookup = (host, opts, cb) => dns.lookup(host, { ...opts, all: true, verbatim: true }, (err, list) => {
    if (err) return cb(err); const ok = list.filter((a) => isPublicIp(a.address)); if (!ok.length) return cb(new Error('not a public address'));
    opts && opts.all ? cb(null, ok) : cb(null, ok[0].address, ok[0].family);
  });
  /** One request to a public https address. Never follows redirects; the body is cut at 'limit' bytes. */
  const pub = (url, { method = 'GET', headers = {}, body, limit = 512 * 1024, timeout = 12000 } = {}) => new Promise((resolve, reject) => {
    let u; try { u = new URL(url); } catch { return reject(new Error('bad address')); }
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return reject(new Error('only plain https addresses are used'));
    const req = https.request(u, { method, headers: { 'user-agent': 'plane', ...headers }, lookup: guardedLookup, agent: false, timeout }, (res) => {
      const chunks = []; let n = 0;
      res.on('data', (c) => { n += c.length; if (n <= limit) chunks.push(c); else res.destroy(); });
      res.on('close', () => resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timed out'))); req.on('error', reject);
    if (body) req.write(body); req.end();
  });
  const pubJson = async (url, opt) => { const r = await pub(url, opt); let j = null; try { j = JSON.parse(r.body.toString('utf8')); } catch {} return { ...r, json: j }; };

  // ---------- a site's own icon ----------
  // Asked of the site itself (its page, then /favicon.ico), so no icon service learns which apps you look at. Cached for a month.
  const ICONS = path.join(DATA, 'icons');
  const DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
  const TYPES = { 'image/png': 'png', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'image/svg+xml': 'svg', 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/gif': 'gif' };
  const sniff = (b) => (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'png' : b.length > 4 && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0 ? 'ico' : b.length > 3 && b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b.length > 6 && b.subarray(0, 4).toString() === 'GIF8' ? 'gif' : b.length > 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'webp' : /<svg[\s>]/i.test(b.subarray(0, 2048).toString('utf8')) ? 'svg' : '');
  const MIME = { png: 'image/png', ico: 'image/x-icon', svg: 'image/svg+xml', webp: 'image/webp', jpg: 'image/jpeg', gif: 'image/gif' };
  async function fetchIcon(domain, depth = 0) {
    const follow = async (url, hops = 0) => { const r = await pub(url, { limit: 2 * 1024 * 1024, headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36', accept: 'text/html,image/*;q=0.9,*/*;q=0.5' } }); if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location && hops < 3) return follow(new URL(r.headers.location, url).href, hops + 1); return { ...r, url }; };
    const cands = []; let transient = false;
    try {
      const page = await follow('https://' + domain + '/');
      if (page.status === 429 || page.status >= 500) transient = true;
      if (page.status === 200 && /html/i.test(page.headers['content-type'] || '')) {
        const html = page.body.toString('utf8');
        const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /rel\s*=\s*["']?[^"'>]*\b(icon|apple-touch-icon)\b/i.test(t));
        const rank = (t) => (/apple-touch-icon/i.test(t) ? 0 : /\.svg|image\/svg/i.test(t) ? 1 : 2);
        for (const t of links.sort((a, b) => rank(a) - rank(b))) { const h = t.match(/href\s*=\s*["']([^"']+)["']/i); if (h) { try { cands.push(new URL(h[1].replace(/&amp;/g, '&'), page.url).href); } catch {} } }
      }
    } catch { transient = true; }
    cands.push('https://' + domain + '/favicon.ico');
    for (const url of cands.slice(0, 5)) {
      try { const r = await follow(url); if (r.status !== 200 || !r.body.length) continue; const kind = sniff(r.body) || TYPES[String(r.headers['content-type'] || '').split(';')[0].trim()]; if (kind && r.body.length < 1024 * 1024) return { kind, body: r.body }; } catch {}
    }
    return transient ? { transient: true } : null;
  }
  const inflight = new Map();
  let running = 0; const waiting = [];
  const queued = (fn) => new Promise((res, rej) => { const go = () => { running++; fn().then(res, rej).finally(() => { running--; const n = waiting.shift(); if (n) n(); }); }; if (running < 5) go(); else waiting.push(go); });
  /** { type, body } for a domain's icon, or null. */
  async function siteIcon(domainIn) {
    const domain = String(domainIn || '').trim().toLowerCase().replace(/\.$/, ''); if (!DOMAIN.test(domain)) return null;
    fs.mkdirSync(ICONS, { recursive: true });
    const base = path.join(ICONS, domain.replace(/[^a-z0-9.-]/g, '_'));
    for (const [ext, mime] of Object.entries(MIME)) { const f = base + '.' + ext; try { const st = fs.statSync(f); if (Date.now() - st.mtimeMs < 30 * 864e5) return { type: mime, body: fs.readFileSync(f) }; } catch {} }
    try { const st = fs.statSync(base + '.none'); if (Date.now() - st.mtimeMs < (st.size ? 6e5 : 864e5)) return null; } catch {}
    if (!inflight.has(domain)) inflight.set(domain, queued(() => fetchIcon(domain)).finally(() => inflight.delete(domain)));
    const got = await inflight.get(domain);
    if (!got || got.transient) { fs.writeFileSync(base + '.none', got ? 'x' : ''); return null; }
    fs.writeFileSync(base + '.' + got.kind, got.body); return { type: MIME[got.kind], body: got.body };
  }

  // ---------- vendors' own MCP servers: sign in with your own account ----------
  // [id, name, url, domain, category, blurb]. "oauth" ones register Plane as a client when you press Connect (dynamic client
  // registration), then you sign in on the vendor's own page. "open" ones answer with no sign-in. Run probeCatalog() to check each live.
  const OAUTH = [
    ['linear', 'Linear', 'https://mcp.linear.app/mcp', 'linear.app', 'project management', 'Issues, projects and cycles in Linear'],
    ['notion', 'Notion', 'https://mcp.notion.com/mcp', 'notion.so', 'documents', 'Search, read and write pages and databases'],
    ['atlassian', 'Atlassian', 'https://mcp.atlassian.com/v1/sse', 'atlassian.com', 'project management', 'Jira issues and Confluence pages'],
    ['sentry', 'Sentry', 'https://mcp.sentry.dev/mcp', 'sentry.io', 'developer', 'Errors, issues and releases from Sentry'],
    ['stripe', 'Stripe', 'https://mcp.stripe.com', 'stripe.com', 'payments', 'Customers, payments, invoices and refunds'],
    ['cloudflare', 'Cloudflare', 'https://bindings.mcp.cloudflare.com/mcp', 'cloudflare.com', 'developer', 'Workers, KV, R2 and D1 in your account'],
    ['paypal', 'PayPal', 'https://mcp.paypal.com/mcp', 'paypal.com', 'payments', 'Invoices, orders, refunds and disputes'],
    ['intercom', 'Intercom', 'https://mcp.intercom.com/mcp', 'intercom.com', 'customer support', 'Conversations, contacts and help articles'],
    ['supabase', 'Supabase', 'https://mcp.supabase.com/mcp', 'supabase.com', 'developer', 'Projects, tables, SQL and edge functions'],
    ['neon', 'Neon', 'https://mcp.neon.tech/mcp', 'neon.tech', 'developer', 'Serverless Postgres projects, branches and queries'],
    ['canva', 'Canva', 'https://mcp.canva.com/mcp', 'canva.com', 'design', 'Find, create and export Canva designs'],
    ['webflow', 'Webflow', 'https://mcp.webflow.com/mcp', 'webflow.com', 'design', 'Sites, pages and CMS collections'],
    ['wix', 'Wix', 'https://mcp.wix.com/mcp', 'wix.com', 'design', 'Sites, stores and bookings on Wix'],
    ['monday', 'monday.com', 'https://mcp.monday.com/mcp', 'monday.com', 'project management', 'Boards, items and updates'],
    ['netlify', 'Netlify', 'https://netlify-mcp.netlify.app/mcp', 'netlify.com', 'developer', 'Sites, deploys and environment settings'],
    ['prisma', 'Prisma', 'https://mcp.prisma.io/mcp', 'prisma.io', 'developer', 'Prisma Postgres databases and migrations'],
    ['airtable', 'Airtable', 'https://mcp.airtable.com/mcp', 'airtable.com', 'database', 'Bases, tables and records'],
    ['zapier', 'Zapier', 'https://mcp.zapier.com/api/mcp/mcp', 'zapier.com', 'automation', 'Thousands of apps through your Zapier account'],
    ['clickup', 'ClickUp', 'https://mcp.clickup.com/mcp', 'clickup.com', 'project management', 'Tasks, lists and docs'],
    ['attio', 'Attio', 'https://mcp.attio.com/mcp', 'attio.com', 'crm', 'Records, lists and notes in your CRM'],
    ['miro', 'Miro', 'https://mcp.miro.com/', 'miro.com', 'design', 'Boards, sticky notes and diagrams'],
    ['posthog', 'PostHog', 'https://mcp.posthog.com/mcp', 'posthog.com', 'analytics', 'Insights, feature flags and events'],
    ['amplitude', 'Amplitude', 'https://mcp.amplitude.com/mcp', 'amplitude.com', 'analytics', 'Charts, cohorts and experiments'],
    ['gitlab', 'GitLab', 'https://gitlab.com/api/v4/mcp', 'gitlab.com', 'developer', 'Projects, issues and merge requests'],
    ['fireflies', 'Fireflies', 'https://mcp.fireflies.ai/mcp', 'fireflies.ai', 'meetings', 'Meeting transcripts and summaries'],
    ['grafana', 'Grafana', 'https://mcp.grafana.com/mcp', 'grafana.com', 'developer', 'Dashboards, metrics and alerts'],
    ['railway', 'Railway', 'https://mcp.railway.com/mcp', 'railway.com', 'developer', 'Projects, services and deploys'],
    ['todoist', 'Todoist', 'https://ai.todoist.net/mcp', 'todoist.com', 'productivity', 'Tasks, projects and due dates'],
    ['square', 'Square', 'https://mcp.squareup.com/sse', 'squareup.com', 'payments', 'Payments, orders, customers and catalog'],
    ['vercel', 'Vercel', 'https://mcp.vercel.com', 'vercel.com', 'developer', 'Projects, deployments and logs'],
    ['klaviyo', 'Klaviyo', 'https://mcp.klaviyo.com/mcp', 'klaviyo.com', 'marketing', 'Campaigns, flows, lists and profiles'],
    ['postman', 'Postman', 'https://mcp.postman.com/mcp', 'postman.com', 'developer', 'Workspaces, collections and APIs'],
    ['sanity', 'Sanity', 'https://mcp.sanity.io', 'sanity.io', 'content', 'Documents, schemas and releases in Sanity'],
    ['contentful', 'Contentful', 'https://mcp.contentful.com/mcp', 'app.contentful.com', 'content', 'Entries, assets and content types'],
    ['jotform', 'Jotform', 'https://mcp.jotform.com/mcp', 'jotform.com', 'forms', 'Forms and their submissions'],
    ['otter', 'Otter', 'https://mcp.otter.ai/mcp', 'otter.ai', 'meetings', 'Meeting transcripts and summaries from Otter'],
    ['launchdarkly', 'LaunchDarkly', 'https://mcp.launchdarkly.com/mcp', 'launchdarkly.com', 'developer', 'Feature flags, segments and experiments'],
    ['axiom', 'Axiom', 'https://mcp.axiom.co/mcp', 'axiom.co', 'developer', 'Logs, traces and queries'],
    ['upstash', 'Upstash', 'https://mcp.upstash.com/mcp', 'upstash.com', 'developer', 'Redis, QStash and vector databases'],
    ['clerk', 'Clerk', 'https://mcp.clerk.com/mcp', 'clerk.com', 'developer', 'Users, organizations and sessions in Clerk'],
  ];
  const OPEN = [
    ['huggingface', 'Hugging Face', 'https://huggingface.co/mcp', 'huggingface.co', 'research', 'Models, datasets, Spaces and papers'],
    ['exa', 'Exa', 'https://mcp.exa.ai/mcp', 'exa.ai', 'search', 'Web search and page contents'],
    ['context7', 'Context7', 'https://mcp.context7.com/mcp', 'context7.com', 'developer', 'Current docs for any library'],
    ['deepwiki', 'DeepWiki', 'https://mcp.deepwiki.com/mcp', 'devin.ai', 'developer', 'Ask about any public GitHub repository'],
    ['microsoftlearn', 'Microsoft Learn', 'https://learn.microsoft.com/api/mcp', 'learn.microsoft.com', 'developer', "Search Microsoft's official docs and code samples"],
    ['cloudflaredocs', 'Cloudflare Docs', 'https://docs.mcp.cloudflare.com/mcp', 'developers.cloudflare.com', 'developer', "Search Cloudflare's developer docs"],
  ];
  const REMOTE = [...OAUTH.map(([id, name, url, domain, category, blurb]) => ({ id, name, url, domain, category, blurb, auth: 'oauth' })), ...OPEN.map(([id, name, url, domain, category, blurb]) => ({ id, name, url, domain, category, blurb, auth: 'open' }))];
  const TOKEN_META = { github: ['github.com', 'developer'], linear: ['linear.app', 'project management'], notion: ['notion.so', 'documents'], stripe: ['stripe.com', 'payments'], slack: ['slack.com', 'messaging'] };
  /** One catalog: vendors' own servers (sign in), plus token apps; an app can have both ways in. */
  const unifiedCatalog = () => {
    const out = REMOTE.map((r) => { const t = CATALOG.find((c) => c.id === r.id); return { id: r.id, name: r.name, domain: r.domain, category: r.category, blurb: r.blurb, auth: r.auth, token: t ? { fields: t.fields, steps: t.steps, link: t.link } : null }; });
    for (const t of CATALOG) if (!out.some((o) => o.id === t.id)) out.push({ id: t.id, name: t.name, domain: TOKEN_META[t.id]?.[0] || '', category: TOKEN_META[t.id]?.[1] || 'developer', blurb: t.blurb, auth: 'token', token: { fields: t.fields, steps: t.steps, link: t.link } });
    return out.sort((a, b) => a.name.localeCompare(b.name));
  };

  // ---------- signing in (OAuth with dynamic client registration and PKCE) ----------
  const REDIRECT = () => 'http://127.0.0.1:' + PORT + '/api/oauth/callback';
  const pending = new Map(); // state -> flow
  const b64u = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const form = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  const sameHost = (a, b) => { try { return new URL(a).host === new URL(b).host; } catch { return false; } };
  // where the server's sign-in lives: from its 401, else its well-known documents, else the usual paths
  async function discover(serverUrl) {
    const origin = new URL(serverUrl).origin, notes = {};
    let resource = null, asUrl = origin;
    try { // an unauthenticated call tells us where to look
      const r = await fetch(serverUrl, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(INIT), signal: AbortSignal.timeout(15000) });
      const wa = r.headers.get('www-authenticate') || ''; const m = wa.match(/resource_metadata="?([^",\s]+)"?/i); if (m) resource = m[1]; const sc = wa.match(/scope="([^"]+)"/i); if (sc) notes.scope = sc[1];
      if (r.status !== 401 && r.status !== 403) notes.open = r.ok;
    } catch (e) { throw new Error('Could not reach it: ' + (e.message || e)); }
    const get = async (u) => { const loop = new URL(u).hostname === '127.0.0.1' || new URL(u).hostname === 'localhost'; if (loop) { const r = await fetch(u, { signal: AbortSignal.timeout(10000) }); return { status: r.status, json: await r.json().catch(() => null) }; } return pubJson(u); };
    const prUrls = [resource, origin + '/.well-known/oauth-protected-resource' + (new URL(serverUrl).pathname !== '/' ? new URL(serverUrl).pathname : ''), origin + '/.well-known/oauth-protected-resource'].filter(Boolean);
    for (const u of prUrls) { try { const r = await get(u); if (r.status === 200 && r.json?.authorization_servers?.[0]) { asUrl = r.json.authorization_servers[0]; if (r.json.scopes_supported && !notes.scope) notes.scopes = r.json.scopes_supported; break; } } catch {} }
    let meta = null; const asO = new URL(asUrl);
    for (const u of [asO.origin + '/.well-known/oauth-authorization-server' + (asO.pathname !== '/' ? asO.pathname : ''), asO.origin + '/.well-known/oauth-authorization-server', asO.origin + '/.well-known/openid-configuration']) { try { const r = await get(u); if (r.status === 200 && r.json?.authorization_endpoint && r.json?.token_endpoint) { meta = r.json; break; } } catch {} }
    if (!meta) throw new Error('It does not offer a sign-in that apps like this can use.');
    for (const k of ['authorization_endpoint', 'token_endpoint', 'registration_endpoint']) if (meta[k] && !sameHost(meta[k], serverUrl) && !/^https:/.test(meta[k])) throw new Error('Its sign-in points somewhere that is not secure.');
    return { meta, notes };
  }
  async function register(meta) {
    if (!meta.registration_endpoint) throw new Error('This app only signs in through apps it has registered by hand, so it cannot be connected here yet.');
    const body = JSON.stringify({ client_name: 'Plane', redirect_uris: [REDIRECT()], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' });
    const loop = /^http:\/\/(127\.0\.0\.1|localhost)/.test(meta.registration_endpoint);
    const r = loop ? await fetch(meta.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body }).then(async (x) => ({ status: x.status, json: await x.json().catch(() => null) })) : await pubJson(meta.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body });
    if (![200, 201].includes(r.status) || !r.json?.client_id) throw new Error('It would not register Plane as an app' + (r.json?.error_description ? ': ' + r.json.error_description : '.'));
    return { clientId: r.json.client_id, clientSecret: r.json.client_secret || '' };
  }
  async function beginSignIn(id) {
    const servers = load(), s = servers.find((x) => x.id === id); if (!s) return { error: 'Not found.' };
    let found; try { found = await discover(s.url); } catch (e) { return { error: String(e.message || e) }; }
    let reg; try { reg = await register(found.meta); } catch (e) { return { error: String(e.message || e) }; }
    const verifier = b64u(crypto.randomBytes(32)), state = b64u(crypto.randomBytes(18));
    const scope = found.notes.scope || (Array.isArray(found.notes.scopes) ? found.notes.scopes.join(' ') : '');
    const url = new URL(found.meta.authorization_endpoint);
    for (const [k, v] of Object.entries({ response_type: 'code', client_id: reg.clientId, redirect_uri: REDIRECT(), state, code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', resource: s.url, ...(scope ? { scope } : {}) })) url.searchParams.set(k, v);
    for (const [k, f] of pending) if (Date.now() - f.at > 10 * 60 * 1000) pending.delete(k);
    pending.set(state, { id, verifier, tokenEndpoint: found.meta.token_endpoint, clientId: reg.clientId, clientSecret: reg.clientSecret, resource: s.url, at: Date.now() });
    s.status = 'signin'; s.enabled = false; s.error = ''; save(servers); notify();
    return { authUrl: url.href, id };
  }
  const tokenCall = async (endpoint, params) => {
    const body = form(params), loop = /^http:\/\/(127\.0\.0\.1|localhost)/.test(endpoint);
    if (loop) { const x = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body }); return { status: x.status, json: await x.json().catch(() => null) }; }
    return pubJson(endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body });
  };
  const storeTokens = (s, sec, tok, flow) => { sec.oauth = { clientId: flow.clientId, clientSecret: flow.clientSecret, tokenEndpoint: flow.tokenEndpoint, resource: flow.resource, access: tok.access_token, refresh: tok.refresh_token || sec.oauth?.refresh || '', expires: tok.expires_in ? Date.now() + Number(tok.expires_in) * 1000 : 0 }; s.sealed = seal(sec); };
  /** The page the browser lands on after signing in. Returns the HTML to show. */
  async function finishSignIn(state, code, error) {
    const flow = pending.get(state); pending.delete(state);
    const page = (title, msg) => '<!doctype html><meta charset=utf-8><title>' + title + '</title><body style="font:15px system-ui;display:grid;place-items:center;height:100vh;margin:0;color:#1c1c1c"><div style="text-align:center"><h2 style="margin:0 0 8px">' + title + '</h2><p style="margin:0;color:#666">' + msg + '</p></div>';
    if (!flow || Date.now() - flow.at > 10 * 60 * 1000) return page('That sign-in expired', 'Go back to Plane and press Connect again.');
    const servers = load(), s = servers.find((x) => x.id === flow.id); if (!s) return page('Not found', 'That connection was removed.');
    if (error || !code) { s.status = 'failed'; s.error = 'Sign-in was cancelled or refused' + (error ? ' (' + String(error).slice(0, 80) + ')' : '') + '.'; save(servers); notify(); return page('Sign-in did not finish', 'You can close this tab and try again in Plane.'); }
    try {
      const r = await tokenCall(flow.tokenEndpoint, { grant_type: 'authorization_code', code, redirect_uri: REDIRECT(), client_id: flow.clientId, client_secret: flow.clientSecret, code_verifier: flow.verifier, resource: flow.resource });
      if (r.status !== 200 || !r.json?.access_token) throw new Error('The app would not give Plane access' + (r.json?.error_description ? ': ' + r.json.error_description : '.'));
      const sec = unseal(s.sealed); storeTokens(s, sec, r.json, flow); s.wantOn = true; save(servers);
    } catch (e) { s.status = 'failed'; s.error = String(e.message || e).slice(0, 200); save(servers); notify(); return page('Sign-in did not finish', 'You can close this tab and try again in Plane.'); }
    await applyTest(flow.id); notify();
    return page('Connected', 'You can close this tab and go back to Plane.');
  }
  /** Renews sign-ins that expire soon; called every few minutes. A refused refresh asks you to sign in again. */
  async function refreshAll() {
    for (const s0 of load()) {
      const sec0 = unseal(s0.sealed), o = sec0.oauth; if (!o || !o.refresh || !o.expires || o.expires - Date.now() > 10 * 60 * 1000) continue;
      try {
        const r = await tokenCall(o.tokenEndpoint, { grant_type: 'refresh_token', refresh_token: o.refresh, client_id: o.clientId, client_secret: o.clientSecret, resource: o.resource });
        const servers = load(), s = servers.find((x) => x.id === s0.id); if (!s) continue; const sec = unseal(s.sealed);
        if (r.status === 200 && r.json?.access_token) storeTokens(s, sec, r.json, o); else if (r.status === 400 || r.status === 401) { s.status = 'reconnect'; s.enabled = false; s.error = 'Its sign-in expired.'; }
        save(servers); notify();
      } catch {}
    }
  }

  /** Checks each catalog row live without an account: sign-in discovery and a registration endpoint, or an open handshake. */
  async function probeCatalog() {
    const out = []; let i = 0;
    const one = async (r) => { try { if (r.auth === 'open') { const n = await testHttp({ url: r.url }, {}); out.push({ id: r.id, ok: true, note: n.length + ' tools' }); } else { const f = await discover(r.url); out.push({ id: r.id, ok: !!f.meta.registration_endpoint, note: f.meta.registration_endpoint ? 'dcr ok' : 'no registration endpoint' }); } } catch (e) { out.push({ id: r.id, ok: false, note: String(e.message || e).slice(0, 90) }); } };
    await Promise.all(Array.from({ length: 8 }, async () => { while (i < REMOTE.length) await one(REMOTE[i++]); }));
    return out;
  }

  // ---------- operations ----------
  async function applyTest(id) {
    const servers = load(), s = servers.find((x) => x.id === id); if (!s) return null;
    const r = await probe(s), fresh = load(), t = fresh.find((x) => x.id === id); if (!t) return null;
    t.at = Date.now();
    if (r.ok) { t.status = 'ok'; t.tools = r.tools; t.toolNames = r.names.slice(0, 80); t.error = ''; if (t.wantOn !== false) t.enabled = true; } else { t.status = r.auth ? (unseal(t.sealed).oauth ? 'reconnect' : (t.url && !Object.keys(unseal(t.sealed).headers || {}).length ? 'signin-needed' : 'auth')) : 'failed'; t.error = r.error; t.enabled = false; }
    delete t.wantOn; save(fresh); return view(t);
  }
  const add = (def) => {
    const servers = load(), id = uid();
    servers.push({ id, name: uniqueName(servers, def.name), app: def.app || '', domain: def.domain || (def.kind === 'http' ? (() => { try { return new URL(def.url).hostname; } catch { return ''; } })() : ''), auth: def.auth || 'custom', kind: def.kind, url: def.url || '', command: def.command || '', args: def.args || [], sealed: seal({ headers: def.headers || {}, env: def.env || {} }), enabled: false, status: 'untested', tools: 0, error: '', at: 0 });
    save(servers); return id;
  };
  async function connectApp(appId, values) {
    const app = CATALOG.find((a) => a.id === appId); if (!app) return { error: 'Unknown app.' };
    const v = {}; for (const f of app.fields) { v[f.key] = String(values?.[f.key] || '').trim(); if (!v[f.key]) return { error: f.label + ' is empty.' }; if (/[\r\n]/.test(v[f.key])) return { error: f.label + ' has a line break in it.' }; }
    let who; try { who = await app.check(v); } catch (e) { return { error: String(e.message || e) }; }
    const def = { ...app.build(v), name: app.id, app: app.id }, servers = load(), existing = servers.find((s) => s.app === app.id);
    let id;
    if (existing) { existing.sealed = seal({ headers: def.headers || {}, env: def.env || {} }); existing.wantOn = true; save(servers); id = existing.id; } else id = add(def);
    const s = await applyTest(id);
    return { server: s, who };
  }
  async function addCustom(def) {
    if (def.kind === 'http') { try { const u = new URL(def.url); if (!/^https?:$/.test(u.protocol)) throw 0; } catch { return { error: 'That is not a web address (it should start with https://).' }; } }
    else if (!def.command || /[\r\n]/.test(def.command)) return { error: 'Give the command to run.' };
    const id = add(def); const v = await applyTest(id);
    if (def.kind === 'http' && v && v.status === 'signin-needed') { const r = await beginSignIn(id); if (!r.error) return { server: conn_view(id), authUrl: r.authUrl }; }
    return { server: v };
  }
  const conn_view = (id) => { const s = load().find((x) => x.id === id); return s ? view(s) : null; };
  /** A vendor's own server from the catalog: open ones are tried at once, the others start a sign-in. */
  async function connectRemote(catalogId) {
    const r = REMOTE.find((x) => x.id === catalogId); if (!r) return { error: 'Unknown app.' };
    const servers = load(); let s = servers.find((x) => x.app === r.id && x.url === r.url);
    let id; if (s) id = s.id; else id = add({ name: r.id, app: r.id, kind: 'http', url: r.url, domain: r.domain, auth: r.auth });
    if (r.auth === 'open') { const cur = load().find((x) => x.id === id); cur.wantOn = true; save(load().map((x) => (x.id === id ? cur : x))); return { server: await applyTest(id) }; }
    const b = await beginSignIn(id); if (b.error) { const all = load(), t = all.find((x) => x.id === id); if (t) { t.status = 'failed'; t.error = b.error; save(all); } return { error: b.error, server: conn_view(id) }; }
    return { server: conn_view(id), authUrl: b.authUrl };
  }
  async function toggle(id, on) {
    const servers = load(), s = servers.find((x) => x.id === id); if (!s) return null;
    if (!on) { s.enabled = false; save(servers); return view(s); }
    if (s.auth === 'oauth' && !unseal(s.sealed).oauth?.access) return view(s);
    s.wantOn = true; save(servers); const v = await applyTest(id); return v; // switching on tests it first; one that fails stays off
  }
  function setKeys(id, keys) {
    const servers = load(), s = servers.find((x) => x.id === id); if (!s) return null;
    const sec = unseal(s.sealed);
    for (const [k, val] of Object.entries(keys?.headers || {})) if (String(val)) (sec.headers ||= {})[k] = String(val);
    for (const [k, val] of Object.entries(keys?.env || {})) if (String(val)) (sec.env ||= {})[k] = String(val);
    s.sealed = seal(sec); s.wantOn = true; save(servers); return true;
  }
  const remove = (id) => { const servers = load(), n = servers.filter((s) => s.id !== id); save(n); return n.length !== servers.length; };

  // ---------- what Claude gets ----------
  /** Writes a temp MCP config with the servers that are on; returns its path, or null when there are none. */
  function configFor() {
    const mcpServers = {};
    for (const s of load()) {
      if (!s.enabled) continue; const sec = unseal(s.sealed), hdr = { ...(sec.headers || {}), ...(sec.oauth?.access ? { Authorization: 'Bearer ' + sec.oauth.access } : {}) };
      mcpServers[s.name] = s.kind === 'http' ? { type: 'http', url: s.url, ...(Object.keys(hdr).length ? { headers: hdr } : {}) } : { command: s.command, args: s.args || [], ...(Object.keys(sec.env || {}).length ? { env: sec.env } : {}) };
    }
    if (!Object.keys(mcpServers).length) return null;
    const file = path.join(DATA, `mcp-${uid()}.json`); fs.writeFileSync(file, JSON.stringify({ mcpServers }), { mode: 0o600 }); return file;
  }

  // ---------- reading a pasted setup ----------
  const tokenize = (s) => { const out = []; let cur = '', q = '', has = false; for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === q) q = ''; else if (c === '\\' && q === '"' && i + 1 < s.length) cur += s[++i]; else cur += c; } else if (c === '"' || c === "'") { q = c; has = true; } else if (/\s/.test(c)) { if (cur || has) out.push(cur); cur = ''; has = false; } else if (c === '\\' && s[i + 1] === '\n') { i++; } else cur += c; } if (cur || has) out.push(cur); return out; };
  const PLACEHOLDER = /^(\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|<[^>]*>|YOUR[_-].*|.*_HERE|xxx+|\.\.\.)$/i;
  const hostName = (u) => { try { const h = new URL(u).hostname; if (net.isIP(h) || h === 'localhost') return h; return h.replace(/^(www|mcp|api)\./, '').split('.')[0]; } catch { return 'server'; } };
  const fromObject = (name, o) => {
    if (!o || typeof o !== 'object') return null;
    const headers = { ...(o.headers || {}) }, env = { ...(o.env || {}) };
    if (o.url) return { name, kind: 'http', url: String(o.url), headers, env: {} };
    if (o.command) return { name, kind: 'stdio', command: String(o.command), args: (o.args || []).map(String), headers: {}, env };
    return null;
  };
  /** Turns whatever was pasted into a server definition (or an error). Placeholder values are cleared and listed in `needs`. */
  function parse(textIn) {
    const text = String(textIn || '').trim(); if (!text) return { error: 'Paste a link, a command, or an mcpServers block.' };
    let def = null;
    if (/^https?:\/\/\S+$/i.test(text)) def = { name: hostName(text), kind: 'http', url: text, headers: {}, env: {} };
    else if (text.startsWith('{')) {
      let j; try { j = JSON.parse(text); } catch { return { error: 'That looks like JSON, but it does not parse.' }; }
      const map = j.mcpServers || j.servers; if (map && typeof map === 'object') { const [n, o] = Object.entries(map)[0] || []; def = fromObject(n, o); } else def = fromObject(j.name || 'server', j);
    } else {
      let tk = tokenize(text.replace(/\\\r?\n/g, ' '));
      if (tk[0] === 'claude' && tk[1] === 'mcp' && tk[2] === 'add-json') { const name = tk[3]; let o; try { o = JSON.parse(tk.slice(4).join(' ')); } catch { return { error: 'The JSON in that command does not parse.' }; } def = fromObject(name, o); }
      else if (tk[0] === 'claude' && tk[1] === 'mcp' && tk[2] === 'add') {
        const rest = tk.slice(3), headers = {}, env = {}; let transport = '', pos = [], cmd = null;
        for (let i = 0; i < rest.length; i++) {
          const a = rest[i];
          if (a === '--') { cmd = rest.slice(i + 1); break; }
          if (a === '--transport' || a === '-t') transport = rest[++i];
          else if (a.startsWith('--transport=')) transport = a.slice(12);
          else if (a === '--header' || a === '-H') { const [k, ...v] = String(rest[++i]).split(':'); headers[k.trim()] = v.join(':').trim(); }
          else if (a === '--env' || a === '-e') { const [k, ...v] = String(rest[++i]).split('='); env[k.trim()] = v.join('='); }
          else if (a === '--scope' || a === '-s') i++;
          else if (a.startsWith('-')) continue; else pos.push(a);
        }
        const name = pos[0] || 'server';
        if (cmd && cmd.length) def = { name, kind: 'stdio', command: cmd[0], args: cmd.slice(1), headers: {}, env };
        else if (pos[1] && /^https?:/i.test(pos[1])) def = { name, kind: 'http', url: pos[1], headers, env: {} };
        else if (pos.length > 1) def = { name, kind: 'stdio', command: pos[1], args: pos.slice(2), headers: {}, env };
      } else if (/^(npx|uvx|docker|node|python3?|bunx|deno)$/i.test(tk[0] || '')) {
        const pkg = tk.find((a, i) => i > 0 && !a.startsWith('-')) || tk[0];
        def = { name: String(pkg).replace(/^@/, '').split('/').pop().replace(/^(server-|mcp-)/, '').replace(/(-mcp|-server)$/, '').replace(/@.*$/, ''), kind: 'stdio', command: tk[0], args: tk.slice(1), headers: {}, env: {} };
      }
    }
    if (!def) return { error: 'I could not read that. Try the server link, a "claude mcp add …" line, an npx line or an mcpServers block.' };
    def.name = slug(def.name) || 'server';
    const needs = [];
    for (const [k, v] of Object.entries(def.headers)) if (PLACEHOLDER.test(String(v).replace(/^Bearer\s+/i, '').trim())) { def.headers[k] = ''; needs.push({ where: 'header', key: k }); }
    for (const [k, v] of Object.entries(def.env)) if (PLACEHOLDER.test(String(v).trim()) || v === '') { def.env[k] = ''; needs.push({ where: 'env', key: k }); }
    return { def, needs };
  }

  // a call is allowed only from this app's own page, so a web page you happen to open cannot add a server
  const fromThisApp = (req, port) => {
    const host = String(req.headers.host || '').replace(/:\d+$/, ''), origin = req.headers.origin;
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) return false;
    if (origin && !(origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`)) return false;
    return true;
  };

  return { warmIcons: () => { for (const a of unifiedCatalog()) siteIcon(a.domain).catch(() => {}); }, probeCatalog, catalogView, unifiedCatalog, siteIcon, connectRemote, beginSignIn, finishSignIn, refreshAll, list: () => load().map(view), connectApp, addCustom, toggle, setKeys, applyTest, remove, configFor, parse, fromThisApp };
};
