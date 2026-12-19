import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../lib/api";
import { ask } from "../lib/confirm";
import { subscribe } from "../lib/events";
import { toast } from "../lib/toast";
import { Icon } from "./Icon";

// Plane's model picker: the current model on top, search, recent, then each AI's models,
// then the AIs that are not connected yet with a Connect button, and "use this model for: this chat / all chats".
type ProviderId = "claude" | "codex" | "gemini";
interface Model { id: string; name: string; note: string; provider: ProviderId; extra?: boolean }
interface PStatus { name: string; installed: boolean; signedIn: boolean; installing: boolean }

export const MODEL_LIST: Model[] = [
  { id: "", name: "Default", note: "whatever settings says", provider: "claude" },
  { id: "claude-fable-5-2", name: "Fable 5.2", note: "most capable", provider: "claude" },
  { id: "claude-opus-5-5", name: "Opus 5.5", note: "strong, for big apps", provider: "claude" },
  { id: "claude-sonnet-5-5", name: "Sonnet 5.5", note: "fast, everyday building", provider: "claude" },
  { id: "claude-haiku-5-5", name: "Haiku 5.5", note: "quickest and cheapest", provider: "claude" },
  { id: "sonnet", name: "Sonnet (latest)", note: "follows Claude Code's alias", provider: "claude", extra: true },
  { id: "opus", name: "Opus (latest)", note: "follows Claude Code's alias", provider: "claude", extra: true },
  { id: "haiku", name: "Haiku (latest)", note: "follows Claude Code's alias", provider: "claude", extra: true },
  { id: "codex", name: "ChatGPT", note: "your Codex default model", provider: "codex" },
  { id: "gemini", name: "Gemini", note: "your Gemini CLI default model", provider: "gemini" },
];
const PROVIDER_NAME: Record<ProviderId, string> = { claude: "Claude", codex: "ChatGPT", gemini: "Gemini" };
const providerOf = (id: string): ProviderId => (id.startsWith("codex") ? "codex" : id.startsWith("gemini") ? "gemini" : "claude");
export const modelName = (id: string) => MODEL_LIST.find((m) => m.id === id)?.name ?? (id.includes(":") ? `${PROVIDER_NAME[providerOf(id)]} ${id.split(":")[1]}` : id);

/** Each AI's small mark (simple shapes, not the companies' logos). */
export function Mark({ provider, size = 14 }: { provider: ProviderId; size?: number }) {
  const s = { width: size, height: size, fontSize: size * 0.95, lineHeight: `${size}px` };
  if (provider === "claude") return <span style={{ ...s, color: "#d97757" }} className="inline-grid flex-none place-items-center font-bold">✳</span>;
  if (provider === "gemini") return <span style={{ ...s, background: "linear-gradient(135deg,#4285f4,#9b72cb 55%,#d96570)", WebkitBackgroundClip: "text", color: "transparent" }} className="inline-grid flex-none place-items-center">✦</span>;
  return <span style={{ width: size, height: size }} className="inline-grid flex-none place-items-center rounded-full border-[1.5px] border-ink/70"><i className="block size-[40%] rounded-full bg-ink/70" /></span>;
}

const recentKey = "plane.recentModels", favKey = "plane.favModels";
const readList = (k: string): string[] => { try { const v = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };

export function ModelPicker({ value, owner, onPick, backup }: { value: string; owner: string; onPick(m: string, everywhere: boolean): void; backup?: boolean }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [all, setAll] = useState(false), [more, setMore] = useState(false);
  const [status, setStatus] = useState<Record<string, PStatus>>({}), [favs, setFavs] = useState(readList(favKey));
  const box = useRef<HTMLDivElement>(null), menu = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<React.CSSProperties>({});
  // the menu is drawn over everything (not clipped by the chat panel), below its chip, or above it when there is no room
  const place = () => { const r = btn.current?.getBoundingClientRect(); if (!r) return; const below = innerHeight - r.bottom - 16, above = r.top - 16, up = below < 380 && above > below;
    setPos(up ? { bottom: innerHeight - r.top + 8, right: innerWidth - r.right, maxHeight: Math.min(560, above), transformOrigin: "bottom right" } : { top: r.bottom + 8, right: innerWidth - r.right, maxHeight: Math.min(560, below), transformOrigin: "top right" }); };
  const loadStatus = () => api<Record<string, PStatus>>("/api/providers").then(setStatus);
  useEffect(() => { if (!open) return; loadStatus(); place(); const f = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !menu.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest("[role=alertdialog]")) setOpen(false); }; addEventListener("pointerdown", f); return () => removeEventListener("pointerdown", f); }, [open]);
  useEffect(() => subscribe((ev: any) => {
    if (ev.type !== "providers") return; loadStatus();
    if (ev.id && ev.installed === false && ev.error) toast(`Couldn’t install ${PROVIDER_NAME[ev.id as ProviderId]}: ${ev.error}`);
    if (ev.id && ev.installed) { toast(`${PROVIDER_NAME[ev.id as ProviderId]} installed. Sign in in the window that opens.`); api(`/api/providers/${ev.id}/signin`, "POST"); }
  }), []);
  const ready = (p: ProviderId) => p === "claude" || (status[p]?.installed && status[p]?.signedIn);
  const pick = (id: string) => {
    const r = readList(recentKey).filter((x) => x !== id); localStorage.setItem(recentKey, JSON.stringify([id, ...r].slice(0, 4)));
    onPick(id, all); setOpen(false); setQ("");
  };
  const fav = (id: string) => { const f = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id]; setFavs(f); localStorage.setItem(favKey, JSON.stringify(f)); };
  const connect = async (p: ProviderId) => {
    const st = status[p];
    if (!st?.installed) {
      if (!(await ask({ title: `connect ${PROVIDER_NAME[p]}?`, body: `Plane runs ${PROVIDER_NAME[p]} through its official command-line tool. This installs it from npm (${p === "codex" ? "@openai/codex" : "@google/gemini-cli"}) for your user, then opens its sign-in so you log in with your own account.`, ok: "install and sign in" }))) return;
      const r = await api<{ error?: string }>(`/api/providers/${p}/install`, "POST"); if (r.error) return toast(r.error); toast(`Installing ${PROVIDER_NAME[p]}…`); loadStatus(); return;
    }
    await api(`/api/providers/${p}/signin`, "POST"); toast(`Finish signing in to ${PROVIDER_NAME[p]} in the window that opened, then come back.`);
  };

  const ql = q.trim().toLowerCase();
  const match = (m: Model) => !ql || (m.name + " " + m.note + " " + PROVIDER_NAME[m.provider]).toLowerCase().includes(ql);
  const recent = readList(recentKey).filter((id) => id !== value && MODEL_LIST.some((m) => m.id === id)).slice(0, 3);
  const groups = useMemo(() => (["claude", "codex", "gemini"] as ProviderId[]).filter(ready).map((p) => ({ p, models: MODEL_LIST.filter((m) => m.provider === p && match(m) && (more || ql || !m.extra)) })), [status, ql, more]); // eslint-disable-line react-hooks/exhaustive-deps
  const offline = (["codex", "gemini"] as ProviderId[]).filter((p) => !ready(p) && (!ql || PROVIDER_NAME[p].toLowerCase().includes(ql)));
  // a typed model name for ChatGPT or Gemini, e.g. "gpt-5" or "gemini-2.5-pro"
  const custom = /^[a-z0-9][a-z0-9._-]{1,59}$/i.test(q.trim()) ? (["codex", "gemini"] as ProviderId[]).filter(ready).map((p) => `${p}:${q.trim()}`) : [];
  const ModelRow = ({ m }: { m: Model }) => (
    <div className="group flex items-center rounded-xl hover:bg-menu-hover">
      <button type="button" onClick={() => pick(m.id)} className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-1.5 text-left">
        <span className="min-w-0 flex-1"><span className="block truncate text-[14px] leading-5">{m.name}</span><span className="block truncate text-[12px] leading-4 text-ink-tertiary">{m.note}</span></span>
        {value === m.id && <Icon name="check" size={14} />}
      </button>
      <button type="button" onClick={() => fav(m.id)} aria-label={favs.includes(m.id) ? "Unstar" : "Star"} className={"mr-1.5 grid size-7 place-items-center rounded-full text-[14px] hover:bg-ink/[0.06] " + (favs.includes(m.id) ? "text-ink" : "text-ink-tertiary opacity-0 group-hover:opacity-100")}>{favs.includes(m.id) ? "★" : "☆"}</button>
    </div>
  );
  const Section = ({ icon, title }: { icon: React.ReactNode; title: string }) => <div className="flex items-center gap-1.5 px-2.5 pt-2.5 pb-1 text-[12px] text-ink-tertiary">{icon}{title}</div>;
  const favModels = MODEL_LIST.filter((m) => favs.includes(m.id) && ready(m.provider) && match(m));
  const label = backup ? (value ? modelName(value) : "None") : modelName(value);

  return (
    <div ref={box} className="relative flex-none">
      <button ref={btn} type="button" onClick={() => setOpen(!open)} className="press flex h-8 max-w-[190px] items-center gap-1.5 rounded-full pr-2 pl-2.5 text-[13px] text-ink shadow-[inset_0_0_0_1px_rgb(29_28_26/0.07)] hover:bg-ink/[0.035]">
        {(!backup || value) && <Mark provider={providerOf(value)} size={13} />}<span className="truncate">{label}</span><Icon name="chev" size={11} className="flex-none rotate-90 text-ink-tertiary" />
      </button>
      {open && createPortal(
        <div ref={menu} style={pos} className="pop fixed z-[150] flex w-[300px] flex-col rounded-[22px] bg-menu text-ink shadow-2xl ring-1 ring-composer-ring">
          <label className="flex h-11 flex-none items-center gap-2 px-3.5 text-ink-tertiary"><Icon name="search" size={15} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="search models" className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-tertiary" /></label>
          <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
            {!ql && (
              <div className="mb-1 flex items-center gap-2.5 rounded-xl px-2.5 py-2">
                {(!backup || value) ? <Mark provider={providerOf(value)} size={16} /> : <span className="size-4" />}
                <span className="min-w-0 flex-1"><span className="block truncate text-[14px] leading-5">{label}</span><span className="block truncate text-[12px] leading-4 text-ink-tertiary">{backup ? `${owner}'s backup` : `${owner}'s model`}</span></span>
                <span className="rounded-full bg-ink/[0.05] px-2 py-0.5 text-[12px] text-ink-secondary">{backup ? "backup" : value ? "this chat" : "default"}</span>
              </div>
            )}
            {backup && !ql && <button type="button" onClick={() => pick("")} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[14px] hover:bg-menu-hover"><span className="flex-1">None</span>{!value && <Icon name="check" size={14} />}</button>}
            <div className="mx-2 my-1 h-px bg-ink/[0.06]" />
            {favModels.length > 0 && <><Section icon="★" title="Starred" />{favModels.map((m) => <ModelRow key={"f" + m.id} m={m} />)}</>}
            {!ql && recent.length > 0 && <><Section icon={<Icon name="clock" size={12} />} title="Recent" />{recent.map((id) => <ModelRow key={"r" + id} m={MODEL_LIST.find((m) => m.id === id)!} />)}</>}
            {groups.map(({ p, models }) => models.length > 0 && (
              <div key={p}><Section icon={<Mark provider={p} size={12} />} title={PROVIDER_NAME[p]} />{models.map((m) => <ModelRow key={m.id} m={m} />)}
                {p === "claude" && !ql && <button type="button" onClick={() => setMore(!more)} className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-[13px] text-ink-secondary hover:bg-menu-hover">{more ? "Show fewer" : `Show all ${MODEL_LIST.filter((m) => m.provider === "claude").length} models`}<Icon name="chev" size={12} className={more ? "-rotate-90" : "rotate-90"} /></button>}
              </div>
            ))}
            {custom.map((id) => <button key={id} type="button" onClick={() => pick(id)} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[14px] hover:bg-menu-hover"><Mark provider={providerOf(id)} size={14} />use “{q.trim()}” on {PROVIDER_NAME[providerOf(id)]}</button>)}
            {offline.length > 0 && (
              <>
                <div className="mx-2 my-1 h-px bg-ink/[0.06]" />
                <div className="px-2.5 pt-1.5 pb-1 text-[12px] text-ink-tertiary">Not connected</div>
                {offline.map((p) => (
                  <div key={p} className="flex items-center gap-2.5 rounded-xl px-2.5 py-1.5">
                    <Mark provider={p} size={15} /><span className="flex-1 text-[14px]">{PROVIDER_NAME[p]}</span>
                    <button type="button" disabled={status[p]?.installing} onClick={() => connect(p)} className="press h-7 rounded-full bg-ink/[0.06] px-3 text-[12px] font-medium hover:bg-ink/10 disabled:opacity-50">{status[p]?.installing ? "installing…" : status[p]?.installed ? "sign in" : "connect"}</button>
                  </div>
                ))}
              </>
            )}
          </div>
          {!backup && (
            <div className="flex-none border-t border-ink/[0.06] p-2">
              <div className="px-1 pb-1.5 text-[12px] text-ink-tertiary">Use this model for</div>
              <div className="relative flex rounded-full bg-ink/[0.05] p-0.5">
                <span className="slide absolute inset-y-0.5 w-[calc(50%-2px)] rounded-full bg-app shadow-sm" style={{ left: all ? "50%" : "2px" }} />
                {[false, true].map((v) => <button key={String(v)} type="button" onClick={() => setAll(v)} className={"relative h-8 flex-1 rounded-full text-[13px] " + (all === v ? "text-ink" : "text-ink-secondary")}>{v ? "all chats" : "this chat"}</button>)}
              </div>
            </div>
          )}
        </div>, document.body
      )}
    </div>
  );
}
