import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ask } from "../lib/confirm";
import { api } from "../lib/api";
import { subscribe } from "../lib/events";
import { toast } from "../lib/toast";
import type { CatalogApp, McpServer } from "../types";
import { Icon } from "./Icon";

interface Parsed { def?: { name: string; kind: "http" | "stdio"; url?: string; command?: string; args?: string[] }; needs?: { where: "header" | "env"; key: string }[]; error?: string }
type Reply = { server?: McpServer; authUrl?: string; who?: string; error?: string };
const INPUT = "w-full rounded-[13px] bg-app px-3 py-2 text-[14px] outline-none shadow-[inset_0_0_0_1px_rgb(29_28_26/0.08)] placeholder:text-ink-tertiary focus:shadow-[inset_0_0_0_1px_rgb(29_28_26/0.28)]";
const BTN = "press h-8 flex-none rounded-full bg-ink/[0.06] px-3.5 text-[13px] font-medium hover:bg-ink/10 disabled:opacity-40";
const BTN_ON = "press h-8 flex-none rounded-full bg-ink px-3.5 text-[13px] font-medium text-app hover:brightness-90 disabled:opacity-40";

/** Opens the vendor's sign-in page in your real browser (the desktop app sends http links there). */
const openSignIn = (url: string) => { const w = window.open(url, "_blank", "noopener"); if (!w) toast("Your browser blocked the sign-in page. Use “Open the sign-in page”."); };

function Switch({ on, busy, onChange, label }: { on: boolean; busy?: boolean; onChange(v: boolean): void; label: string }) {
  return <button role="switch" aria-checked={on} aria-label={label} disabled={busy} onClick={() => onChange(!on)} className={"relative h-5 w-9 flex-none rounded-full transition-colors disabled:opacity-50 " + (on ? "bg-ink" : "bg-raised-hover")}><i className={"absolute top-0.5 size-4 rounded-full bg-app shadow transition-all " + (on ? "left-[18px]" : "left-0.5")} /></button>;
}

/** The app's own icon, asked of its own site by this computer (no icon service involved); a letter until it loads or when it has none. */
export function Mark({ name, domain, size = 36, className = "rounded-xl" }: { name: string; domain?: string; size?: number; className?: string }) {
  const [bad, setBad] = useState(false), [ok, setOk] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => { setBad(false); setOk(false); setTries(0); }, [domain]);
  // a busy or rate-limited site can answer late: look again a couple of times before settling for the letter
  const retry = () => { if (tries < 3) setTimeout(() => setTries((n) => n + 1), 2500 * (tries + 1)); else setBad(true); };
  return (
    <span style={{ width: size, height: size }} className={"relative grid flex-none place-items-center overflow-hidden bg-raised font-semibold text-ink-secondary " + className} >
      <span style={{ fontSize: Math.round(size * 0.4) }}>{name.slice(0, 1).toUpperCase()}</span>
      {domain && !bad && <img key={tries} src={"/api/site-icon?domain=" + encodeURIComponent(domain) + (tries ? "&r=" + tries : "")} alt="" draggable={false} onLoad={() => setOk(true)} onError={retry} style={{ padding: Math.max(1, Math.round(size / 6)) }} className={"absolute inset-0 size-full bg-white object-contain " + (ok ? "opacity-100" : "opacity-0")} />}
    </span>
  );
}

function status(s: McpServer) {
  switch (s.status) {
    case "ok": return { text: `Connected, ${s.tools} ${s.tools === 1 ? "tool" : "tools"}${s.enabled ? "" : ", off"}`, tone: "text-ink-secondary" };
    case "signin": return { text: "Waiting for you to sign in on its page…", tone: "text-ink-secondary" };
    case "signin-needed": return { text: "Saved, but off: it wants you to sign in.", tone: "text-danger" };
    case "reconnect": return { text: "Saved, but off: " + (s.error || "its sign-in ended.") + " Sign in again.", tone: "text-danger" };
    case "auth": return { text: "Saved, but off: " + s.error + " Check the keys.", tone: "text-danger" };
    case "failed": return { text: "Saved, but off: the test failed. " + s.error, tone: "text-danger" };
    default: return { text: "Not tested yet", tone: "text-ink-tertiary" };
  }
}

function KeysForm({ s, onDone }: { s: McpServer; onDone(): void }) {
  const names = [...s.headers.map((k) => ["headers", k] as const), ...s.env.map((k) => ["env", k] as const)];
  const [vals, setVals] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const body: any = { headers: {}, env: {}, enabled: true };
    for (const [w, k] of names) if (vals[w + k]) body[w][k] = vals[w + k];
    const r = await api<Reply>("/api/connections/" + s.id, "PUT", body); setBusy(false);
    if (r.error) toast(r.error); else { toast(r.server?.status === "ok" ? `Connected, ${r.server.tools} tools` : "Still not connecting"); onDone(); }
  };
  return (
    <div className="mx-1 mt-1 mb-2 flex flex-col gap-2.5 rounded-[18px] bg-card p-3.5 animate-fade-in">
      <div className="text-[12px] text-ink-secondary">Type just the values to replace; blank ones keep what was saved. They are never shown again.</div>
      {names.map(([w, k]) => <label key={w + k} className="flex flex-col gap-1 text-[12px] text-ink-secondary">{k}<input type="password" autoComplete="off" spellCheck={false} value={vals[w + k] || ""} onChange={(e) => setVals({ ...vals, [w + k]: e.target.value })} className={INPUT} /></label>)}
      {!names.length && <div className="text-[12px] text-ink-secondary">This server has no keys saved.</div>}
      <div className="flex gap-2"><button className={BTN_ON} disabled={busy} onClick={go}>{busy ? "Testing…" : "Save and test"}</button><button className={BTN} onClick={onDone}>Cancel</button></div>
    </div>
  );
}

/** a small "…" menu, closed by a click anywhere else */
function RowMenu({ label, items }: { label: string; items: { label: string; danger?: boolean; onSelect(): void }[] }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const f = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; addEventListener("pointerdown", f); return () => removeEventListener("pointerdown", f); }, [open]);
  return (
    <div ref={box} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)} className="grid size-8 place-items-center rounded-full text-[16px] leading-none text-ink-secondary hover:bg-ink/[0.06]">⋯</button>
      {open && <div className="absolute right-0 top-9 z-20 min-w-[170px] rounded-2xl bg-menu p-1.5 shadow-2xl ring-1 ring-composer-ring animate-fade-in">{items.map((i) => <button key={i.label} type="button" onClick={() => { setOpen(false); i.onSelect(); }} className={"block w-full rounded-xl px-3 py-1.5 text-left text-[13px] hover:bg-menu-hover " + (i.danger ? "text-danger" : "")}>{i.label}</button>)}</div>}
    </div>
  );
}

const Dot = ({ tone, label }: { tone: "good" | "warn" | "off"; label: string }) => <span title={label} aria-label={label} className={"inline-block size-2 flex-none rounded-full " + (tone === "good" ? "bg-emerald-500" : tone === "warn" ? "bg-amber-500" : "bg-ink-tertiary/50")} />;

function ServerRow({ s, app, reload }: { s: McpServer; app?: CatalogApp; reload(): void }) {
  const [busy, setBusy] = useState(false), [keys, setKeys] = useState(false), [abilities, setAbilities] = useState(false);
  const signIn = s.status === "signin" || s.status === "reconnect" || s.status === "signin-needed";
  const label = app?.name || s.name, st = status(s);
  const tone = s.status === "ok" ? (s.enabled ? "good" : "off") : "warn";
  const line = s.status === "ok" ? (s.enabled ? "ready" : "off") : s.status === "signin" ? "waiting for sign-in" : signIn ? "needs sign-in" : s.status === "auth" ? "needs its keys" : "not connecting";
  const toggle = async (on: boolean) => { setBusy(true); const r = await api<Reply>("/api/connections/" + s.id, "PUT", { enabled: on }); setBusy(false); if (r.error) toast(r.error); else if (on && !r.server?.enabled) toast("Couldn’t connect, so it stays off"); reload(); };
  const test = async () => { setBusy(true); await api("/api/connections/" + s.id + "/test", "POST"); setBusy(false); reload(); };
  const again = async () => { setBusy(true); const r = await api<Reply>("/api/connections/" + s.id + "/signin", "POST"); setBusy(false); if (r.error) toast(r.error); else if (r.authUrl) openSignIn(r.authUrl); reload(); };
  const remove = async () => { if (!(await ask({ title: `remove ${label}?`, body: "its saved sign-in and keys are deleted from this computer.", ok: "remove", danger: true }))) return; await api("/api/connections/" + s.id, "DELETE"); reload(); };
  const menu = [
    ...(s.status === "ok" ? [{ label: s.enabled ? "turn off" : "turn on", onSelect: () => toggle(!s.enabled) }, { label: abilities ? "hide what it can do" : "what it can do", onSelect: () => setAbilities(!abilities) }] : []),
    ...(s.headers.length || s.env.length ? [{ label: "edit keys", onSelect: () => setKeys(!keys) }] : []),
    { label: "test again", onSelect: test },
    { label: "remove", danger: true, onSelect: remove },
  ];
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1.6fr)_90px_minmax(0,1fr)_70px_auto_32px] items-center gap-3 rounded-[18px] bg-card px-3.5 py-2.5 max-md:grid-cols-[minmax(0,1fr)_auto_32px]">
        <div className="flex min-w-0 items-center gap-3">
          <Mark name={label} domain={app?.domain || s.domain} size={32} />
          <div className="min-w-0">
            <div className="flex items-center gap-2"><span className="truncate text-[14px] font-medium">{label}</span><Dot tone={tone} label={line} /></div>
            <div className={"truncate text-[12px] " + (tone === "warn" ? "text-danger" : "text-ink-tertiary")} title={s.error || undefined}>{busy ? "working…" : tone === "warn" ? st.text.replace(/^Saved, but off: /, "") : line}</div>
          </div>
        </div>
        <span className="text-[13px] text-ink-secondary max-md:hidden">{s.auth === "oauth" ? "sign-in" : s.kind === "stdio" ? "program" : s.headers.length ? "token" : "link"}</span>
        <span className="truncate text-[13px] text-ink-secondary max-md:hidden">{app?.category || "custom"}</span>
        <span className="text-[13px] tabular-nums text-ink-secondary max-md:hidden">{s.status === "ok" ? s.tools : "–"}</span>
        <div className="flex justify-end">
          {signIn && <button className={BTN} disabled={busy} onClick={again}>{s.status === "signin" ? "finish sign-in" : "reconnect"}</button>}
          {!signIn && s.status === "auth" && <button className={BTN} onClick={() => setKeys(!keys)}>fix the keys</button>}
          {!signIn && s.status === "failed" && <button className={BTN} onClick={test} disabled={busy}>try again</button>}
        </div>
        <RowMenu label={"More for " + label} items={menu} />
      </div>
      {abilities && <div className="-mt-1 flex flex-wrap gap-1.5 px-14 pb-1">{s.toolNames.map((n) => <span key={n} className="rounded-full bg-card px-2.5 py-0.5 font-mono text-[11px] text-ink-secondary">{n}</span>)}</div>}
      {keys && <KeysForm s={s} onDone={() => { setKeys(false); reload(); }} />}
    </>
  );
}

function TokenForm({ app, onDone, reload }: { app: CatalogApp; onDone(): void; reload(): void }) {
  const tk = app.token!, [vals, setVals] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const go = async () => {
    setBusy(true); setErr("");
    const r = await api<Reply>("/api/connections/app", "POST", { app: app.id, values: vals }); setBusy(false);
    if (r.error) return setErr(r.error);
    onDone(); toast(r.server?.status === "ok" ? `${app.name} connected, ${r.who}` : `${app.name} saved, but it did not connect: ${r.server?.error || ""}`); reload();
  };
  return (
    <div className="mt-3 flex flex-col gap-2.5 rounded-[16px] bg-app p-3.5 shadow-[inset_0_0_0_1px_rgb(29_28_26/0.06)] animate-fade-in">
      <ol className="m-0 flex list-decimal flex-col gap-1 ps-4 text-[13px] leading-snug text-ink-secondary">{tk.steps.map((t) => <li key={t}>{t}</li>)}</ol>
      <a href={tk.link} target="_blank" rel="noreferrer" className="w-fit text-[12px] text-accent-text underline">Open {new URL(tk.link).host}</a>
      {tk.fields.map((f) => <label key={f.key} className="flex flex-col gap-1 text-[12px] text-ink-secondary">{f.label}<input type="password" autoComplete="off" spellCheck={false} placeholder={f.hint} value={vals[f.key] || ""} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} className={INPUT} /></label>)}
      {err && <div className="text-[12px] text-danger">{err}</div>}
      <div className="flex items-center gap-2"><button className={BTN_ON} disabled={busy || tk.fields.some((f) => !vals[f.key]?.trim())} onClick={go}>{busy ? "Checking…" : "Check and connect"}</button><button className={BTN} onClick={onDone}>Cancel</button></div>
      <div className="text-[12px] text-ink-tertiary">It is checked with {app.name} first, then saved on this computer only.</div>
    </div>
  );
}

function CatalogCard({ app, server, reload }: { app: CatalogApp; server?: McpServer; reload(): void }) {
  const [token, setToken] = useState(false), [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true); const r = await api<Reply>("/api/connections/connect", "POST", { app: app.id }); setBusy(false);
    if (r.error) toast(r.error); else if (r.authUrl) { openSignIn(r.authUrl); toast("Finish signing in on " + app.name + "’s page, then come back."); } else if (r.server?.status === "ok") toast(`${app.name} connected, ${r.server.tools} tools`);
    reload();
  };
  if (token && app.token) return <li className="col-span-full rounded-2xl bg-card px-3.5 py-3"><div className="flex items-center gap-3"><Mark name={app.name} domain={app.domain} size={34} /><div className="text-[14px] font-medium">{app.name}</div></div><TokenForm app={app} onDone={() => setToken(false)} reload={reload} /></li>;
  const added = !!server, waiting = server?.status === "signin";
  return (
    <li className="flex min-h-[68px] min-w-0 items-center gap-3 rounded-[18px] bg-card px-3.5 py-3 transition-colors hover:bg-ink/[0.055]">
      <Mark name={app.name} domain={app.domain} size={34} />
      <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-medium">{app.name}</div><div className="truncate text-[13px] text-ink-tertiary" title={app.blurb}>{app.blurb}</div></div>
      {added
        ? <span className="inline-flex flex-none items-center gap-1 px-2 text-[13px] text-ink-tertiary">{waiting ? "waiting…" : <><Icon name="check" size={14} className="text-emerald-500" />added</>}</span>
        : app.auth === "token" ? <button className={BTN} onClick={() => setToken(true)}>connect</button>
        : <div className="flex flex-none items-center gap-1">{app.token && <button title="Use a token instead" className="rounded-full px-2 py-1 text-[12px] text-ink-tertiary hover:bg-ink/[0.06]" onClick={() => setToken(true)}>token</button>}<button className={BTN} disabled={busy} onClick={connect}>{busy ? "connecting" : "connect"}</button></div>}
    </li>
  );
}

function AddServer({ reload }: { reload(): void }) {
  const [text, setText] = useState(""), [p, setP] = useState<Parsed | null>(null), [vals, setVals] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  useEffect(() => { setVals({}); if (!text.trim()) return setP(null); const t = setTimeout(() => api<Parsed>("/api/connections/parse", "POST", { text }).then(setP), 250); return () => clearTimeout(t); }, [text]);
  const add = async () => {
    setBusy(true); const headers: Record<string, string> = {}, env: Record<string, string> = {};
    for (const n of p?.needs || []) (n.where === "header" ? headers : env)[n.key] = vals[n.where + n.key] || "";
    const r = await api<Reply>("/api/connections", "POST", { text, headers, env }); setBusy(false);
    if (r.error) return toast(r.error);
    setText("");
    if (r.authUrl) { openSignIn(r.authUrl); toast("It wants you to sign in. Finish on its page, then come back."); }
    else toast(r.server?.status === "ok" ? `Connected, ${r.server.tools} tools` : "Saved, but off: " + (r.server?.error || "the test failed"));
    reload();
  };
  const missing = (p?.needs || []).some((n) => !vals[n.where + n.key]?.trim());
  return (
    <div className="flex flex-col gap-2 px-3">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} spellCheck={false} placeholder={'Paste a server link, a "claude mcp add …" line, an npx line, or an mcpServers block'} className={INPUT + " resize-none font-mono text-[12px]"} />
      {p?.error && text.trim() && <div className="text-[12px] text-ink-tertiary">{p.error}</div>}
      {p?.def && (
        <div className="flex flex-col gap-2.5 rounded-[18px] bg-card p-3.5 animate-fade-in">
          <div className="text-[13px]"><b>{p.def.name}</b> <span className="text-ink-secondary">{p.def.kind === "http" ? "connects to " + p.def.url : "runs " + [p.def.command, ...(p.def.args || [])].join(" ")}</span></div>
          {p.def.kind === "stdio" && <div className="text-[12px] text-ink-tertiary">This starts a program on your computer when Claude uses it. Add only ones you trust.</div>}
          {(p.needs || []).map((n) => <label key={n.where + n.key} className="flex flex-col gap-1 text-[12px] text-ink-secondary">{n.key} <span className="text-ink-tertiary">(the paste had a placeholder, enter the real value)</span><input type="password" autoComplete="off" spellCheck={false} value={vals[n.where + n.key] || ""} onChange={(e) => setVals({ ...vals, [n.where + n.key]: e.target.value })} className={INPUT} /></label>)}
          <div><button className={BTN_ON} disabled={busy || missing} onClick={add}>{busy ? "Connecting…" : "Add and test"}</button></div>
        </div>
      )}
    </div>
  );
}

const cap = (s: string) => (s === "crm" ? "crm" : s);
const Head = ({ children, note }: { children: React.ReactNode; note?: string }) => <div className="mb-1.5 flex items-baseline justify-between gap-3 px-1"><h3 className="m-0 text-[13px] leading-[18px] font-normal text-ink/[0.68]">{children}</h3>{note && <span className="text-[12px] text-ink-tertiary">{note}</span>}</div>;

export function Apps({ onClose }: { onClose(): void }) {
  const [catalog, setCatalog] = useState<CatalogApp[]>([]), [servers, setServers] = useState<McpServer[]>([]), [q, setQ] = useState(""), [cat, setCat] = useState(""), [limit, setLimit] = useState(30), [loaded, setLoaded] = useState(false);
  const reload = useCallback(() => api<{ catalog: CatalogApp[]; servers: McpServer[] }>("/api/connections").then((r) => { setCatalog(r.catalog || []); setServers(r.servers || []); setLoaded(true); }), []);
  useEffect(() => { reload(); return subscribe((ev: any) => { if (ev.type === "connections") reload(); }); }, [reload]);
  // while a sign-in is open in the browser, look again every few seconds in case its tab never reached us
  useEffect(() => { const t = setInterval(() => { if (servers.some((s) => s.status === "signin")) reload(); }, 3000); return () => clearInterval(t); }, [servers, reload]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const byApp = useMemo(() => new Map(catalog.map((a) => [a.id, a])), [catalog]);
  const ql = q.trim().toLowerCase(), match = (s: string) => !ql || s.toLowerCase().includes(ql);
  const mine = servers.filter((s) => match(s.name + " " + s.domain + " " + s.command + " " + (byApp.get(s.app)?.name || "")));
  const categories = useMemo(() => [...new Set(catalog.map((a) => a.category))].sort(), [catalog]);
  const list = catalog.filter((a) => (!cat || a.category === cat) && match(a.name + " " + a.blurb + " " + a.category)).sort((x, y) => x.name.localeCompare(y.name));
  const serverOf = (id: string) => servers.find((s) => s.app === id);
  const on = servers.filter((s) => s.enabled && s.status === "ok").length;
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-scrim p-5 backdrop-blur-[2px] animate-fade-in" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet-in flex h-[min(780px,100%)] w-[min(980px,100%)] flex-col overflow-hidden rounded-[28px] bg-app shadow-2xl">
        <div className="flex flex-none items-start gap-3 px-7 pt-6 pb-3">
          <div className="min-w-0 flex-1"><h2 className="m-0 text-[22px] font-medium tracking-tight">apps</h2><div className="mt-1 text-[14px] text-ink-secondary">{on ? `${on} connected. Claude can use them in any chat.` : "connect an app and Claude can use it in any chat."}</div></div>
          <label className="relative w-[300px] max-md:w-[200px]"><Icon name="search" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-tertiary" /><input value={q} onChange={(e) => { setQ(e.target.value); setLimit(30); }} placeholder={catalog.length ? `search ${catalog.length} apps` : "search apps"} className="h-10 w-full rounded-full bg-card pl-10 pr-4 text-[14px] outline-none ring-1 ring-composer-ring placeholder:text-ink-tertiary focus:ring-2 focus:ring-focus" /></label>
          <button onClick={onClose} aria-label="Close" className="grid size-9 flex-none place-items-center rounded-full text-ink-secondary shadow-[inset_0_0_0_1px_rgb(29_28_26/0.08)] hover:bg-ink/[0.05] hover:text-ink"><Icon name="x" size={15} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-8">
          <section className="mt-5">
            <Head>connected</Head>
            {mine.length ? (
              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-[minmax(0,1.6fr)_90px_minmax(0,1fr)_70px_auto_32px] gap-3 px-3.5 text-[12px] text-ink-tertiary max-md:hidden"><span>name</span><span>type</span><span>category</span><span>tools on</span><span className="w-[96px]" /><span /></div>
                {mine.map((s) => <ServerRow key={s.id} s={s} app={byApp.get(s.app)} reload={reload} />)}
              </div>
            ) : !loaded ? <div className="h-[76px] animate-pulse rounded-[18px] bg-card" /> : ql ? <p className="m-0 px-1 py-2 text-[14px] text-ink-secondary">nothing connected matches “{q.trim()}”.</p> : (
              <div className="flex items-center gap-4 rounded-[18px] bg-card px-4 py-4">
                <span className="flex flex-none -space-x-2">{["github", "notion", "linear"].map((d) => { const a = catalog.find((x) => x.id === d) || catalog.find((x) => x.name.toLowerCase().startsWith(d)); return a ? <span key={d} className="rounded-[11px] ring-[3px] ring-card"><Mark name={a.name} domain={a.domain} size={32} className="rounded-[10px]" /></span> : null; })}</span>
                <div className="min-w-0 flex-1"><div className="text-[14px] font-medium">nothing connected yet</div><div className="text-[13px] text-ink-secondary">pick an app below and sign in on its own page. every chat can use it after that.</div></div>
              </div>
            )}
          </section>
          <section className="mt-12">
            <div className="mb-2 flex items-baseline justify-between gap-3 px-1"><h3 className="m-0 text-[13px] leading-[18px] font-normal text-ink/[0.68]">all apps</h3><span className="text-[12px] tabular-nums text-ink-tertiary">{loaded ? `${list.length} ${ql || cat ? "match" : "apps"}` : "loading"}</span></div>
            <div className="sticky -top-px z-10 -mx-7 flex gap-1 overflow-x-auto bg-app px-7 py-1.5 [mask-image:linear-gradient(90deg,transparent,#000_28px,#000_calc(100%-28px),transparent)] no-scrollbar" role="radiogroup" aria-label="category">
              {["", ...categories].map((c) => <button key={c || "all"} type="button" role="radio" aria-checked={cat === c} onClick={() => { setCat(c); setLimit(30); }} className={"h-8 flex-none rounded-full px-3 text-[13px] " + (cat === c ? "bg-ink/[0.07] text-ink" : "text-ink-secondary hover:bg-ink/[0.04] hover:text-ink")}>{c ? cap(c) : "all"}</button>)}
            </div>
            {list.length ? (
              <>
                <ul className="m-0 mt-4 grid list-none grid-cols-3 gap-2 p-0 max-lg:grid-cols-2 max-md:grid-cols-1">{list.slice(0, limit).map((app) => <CatalogCard key={app.id} app={app} server={serverOf(app.id)} reload={reload} />)}</ul>
                {list.length > limit && <button type="button" onClick={() => setLimit((n) => n + 60)} className="mt-3 h-11 rounded-full px-4 text-[14px] text-ink-tertiary hover:bg-ink/[0.05]">show more</button>}
              </>
            ) : loaded && <p className="mt-4 text-[14px] text-ink-tertiary">no apps match “{q}”. try another name.</p>}
          </section>
          {!ql && !cat && (
            <section className="mt-12">
              <Head note="any app that has an MCP server">add your own</Head>
              <AddServer reload={reload} />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
