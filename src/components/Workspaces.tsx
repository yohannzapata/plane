import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../lib/api";
import { ask } from "../lib/confirm";
import { subscribe } from "../lib/events";
import { toast } from "../lib/toast";
import { Icon } from "./Icon";

/**
 * Workspaces: separate canvases (widgets, drawings, pictures and videos). Any of them can be made incognito: it is then
 * encrypted on disk with your password, locked whenever Plane starts or you leave it, and opened again with the password.
 */
export interface Workspace { id: string; name: string; incognito: boolean; locked: boolean; active: boolean }
export interface WorkspaceState { active: string; list: Workspace[] }
type Res = WorkspaceState & { error?: string; created?: string };

/** Write what the open canvas hasn't saved yet, so switching or locking never loses the last stroke. */
const flush = async () => { try { await (window as any).planeFlush?.(); } catch { /* nothing to save */ } };

export function useWorkspaces() {
  const [state, setState] = useState<WorkspaceState>({ active: "main", list: [] });
  const refresh = useCallback(async () => { const r = await api<Res>("/api/workspaces"); if (!r.error) setState(r); }, []);
  useEffect(() => { refresh(); return subscribe((ev) => { if (ev.type === "workspaces") refresh(); }); }, [refresh]);
  /** Every change goes through here: save the canvas first, then ask the server, then show what it answered. */
  const act = useCallback(async (url: string, method = "POST", body?: unknown, quiet = false) => {
    await flush();
    const r = await api<Res>(url, method, body);
    if (r.error) { if (!quiet) toast(r.error); return r; }
    setState({ active: r.active, list: r.list }); return r;
  }, []);
  return { state, current: state.list.find((w) => w.id === state.active), act, refresh };
}
type Act = ReturnType<typeof useWorkspaces>["act"];

const GLASS = "bg-composer/90 shadow-[0_4px_12px_-1px_rgb(29_28_26/0.08),0_2px_4px_-2px_rgb(29_28_26/0.06)] ring-[0.5px] ring-ink/[0.08] backdrop-blur-xl";

/** The chip in the top-left pill: which workspace you're in. Dark when it's incognito, so you always know. */
export function WorkspaceChip({ state, act }: { state: WorkspaceState; act: Act }) {
  const [open, setOpen] = useState(false), [rowMenu, setRowMenu] = useState<string | null>(null), [naming, setNaming] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ mode: Mode; w: Workspace } | null>(null), box = useRef<HTMLDivElement>(null);
  const cur = state.list.find((w) => w.id === state.active);
  useEffect(() => {
    if (!open) return;
    const f = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest("[role=alertdialog],[data-ws-sheet]")) { setOpen(false); setRowMenu(null); } };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("[role=alertdialog],[data-ws-sheet]")) { setOpen(false); setRowMenu(null); setNaming(null); } };
    addEventListener("pointerdown", f); addEventListener("keydown", k); return () => { removeEventListener("pointerdown", f); removeEventListener("keydown", k); };
  }, [open]);

  const openWs = async (w: Workspace) => {
    setRowMenu(null);
    if (w.active) return setOpen(false);
    if (w.locked) return setSheet({ mode: "unlock", w });
    const r = await act(`/api/workspaces/${w.id}/open`); if (!r.error) setOpen(false);
  };
  const create = async (name: string) => { setNaming(null); const r = await act("/api/workspaces", "POST", { name }); if (!r.error) { setOpen(false); toast(`opened “${name || "workspace"}”`); } };
  const rename = async (w: Workspace, name: string) => { setNaming(null); if (name && name !== w.name) await act(`/api/workspaces/${w.id}`, "PATCH", { name }); };
  const remove = async (w: Workspace) => {
    setRowMenu(null);
    if (w.locked) return setSheet({ mode: "unlock", w });
    if (!(await ask({ title: `delete “${w.name}”?`, body: "its widgets, drawings, pictures and videos are removed. this cannot be undone.", ok: "delete", danger: true }))) return;
    const r = await act(`/api/workspaces/${w.id}`, "DELETE"); if (!r.error) toast(`deleted “${w.name}”`);
  };
  const lock = async (w: Workspace) => { setRowMenu(null); const r = await act(`/api/workspaces/${w.id}/lock`); if (!r.error) { setOpen(false); toast(`locked “${w.name}”`); } };

  return (
    <div ref={box} className="relative">
      <button onClick={() => { setOpen(!open); setRowMenu(null); }} aria-expanded={open} title="Workspaces"
        className={"flex h-8 max-w-[180px] items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium transition-colors " + (cur?.incognito ? "bg-ink text-app hover:bg-ink/90" : "hover:bg-ink/[0.05] " + (open ? "bg-ink/[0.06]" : ""))}>
        <Icon name={cur?.incognito ? "lock" : "stack"} size={14} className={cur?.incognito ? "" : "text-ink-secondary"} />
        <span className="truncate">{cur?.name || "main"}</span>
        <Icon name="chev" size={11} className={"flex-none transition-transform " + (open ? "-rotate-90" : "rotate-90") + (cur?.incognito ? " opacity-60" : " text-ink-tertiary")} />
      </button>

      {open && (
        <div className={"absolute top-10 left-0 flex w-[272px] flex-col overflow-hidden rounded-[20px] p-1.5 pop [transform-origin:top_left] " + GLASS}>
          <div className="px-2.5 pt-1.5 pb-1 text-[12px] text-ink/[0.55]">workspaces</div>
          <div className="max-h-[min(360px,calc(100vh-220px))] overflow-y-auto no-scrollbar">
            {state.list.map((w) => (
              <div key={w.id}>
                {naming === w.id
                  ? <NameField initial={w.name} onDone={(n) => rename(w, n)} />
                  : (
                    <div className={"group flex h-10 items-center gap-2.5 rounded-[13px] pr-1 pl-2 " + (w.active ? "bg-ink/[0.06]" : "hover:bg-ink/[0.04]")}>
                      <button onClick={() => openWs(w)} onContextMenu={(e) => { e.preventDefault(); setRowMenu(rowMenu === w.id ? null : w.id); }} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                        <span className={"grid size-7 flex-none place-items-center rounded-[9px] text-[12px] font-semibold " + (w.incognito ? "bg-ink text-app" : "bg-card text-ink-secondary shadow-[inset_0_0_0_1px_rgb(29_28_26/0.06)]")}>
                          {w.incognito ? <Icon name={w.locked ? "lock" : "unlock"} size={13} /> : (w.name[0] || "w").toLowerCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] leading-5" title={w.name}>{w.name}</span>
                          {w.incognito && <span className="block text-[11.5px] leading-4 text-ink-tertiary">{w.locked ? "incognito · locked" : "incognito · open"}</span>}
                        </span>
                        {w.active && <Icon name="check" size={14} className="flex-none text-ink-secondary" />}
                      </button>
                      <button onClick={() => setRowMenu(rowMenu === w.id ? null : w.id)} aria-label={`More for ${w.name}`} title="More"
                        className={"grid size-7 flex-none place-items-center rounded-full text-ink-secondary hover:bg-ink/[0.07] hover:text-ink " + (rowMenu === w.id ? "bg-ink/[0.07]" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}>
                        <Icon name="dots" size={16} />
                      </button>
                    </div>
                  )}
                {rowMenu === w.id && (
                  <div className="mx-1 mt-0.5 mb-1.5 flex flex-col rounded-[13px] bg-card p-1 pill-in">
                    <MenuItem icon="pencil" onClick={() => { setRowMenu(null); if (w.locked) return setSheet({ mode: "unlock", w }); setNaming(w.id); }}>rename</MenuItem>
                    {w.incognito
                      ? <>
                          {!w.locked && <MenuItem icon="lock" onClick={() => lock(w)}>lock now</MenuItem>}
                          <MenuItem icon="eye" onClick={() => { setRowMenu(null); setSheet({ mode: "normal", w }); }}>make it normal again</MenuItem>
                        </>
                      : <MenuItem icon="eyeoff" onClick={() => { setRowMenu(null); setSheet({ mode: "incognito", w }); }}>make it incognito</MenuItem>}
                    {w.id !== "main" && <MenuItem icon="trash" danger onClick={() => remove(w)}>delete</MenuItem>}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="mt-1 border-t border-ink/[0.06] pt-1">
            {naming === "new"
              ? <NameField initial="" placeholder="name the workspace" onDone={(n) => (n ? create(n) : setNaming(null))} />
              : <button onClick={() => { setNaming("new"); setRowMenu(null); }} className="flex h-10 w-full items-center gap-2.5 rounded-[13px] pl-2 text-[14px] text-ink-secondary hover:bg-ink/[0.04] hover:text-ink">
                  <span className="grid size-7 place-items-center rounded-[9px] shadow-[inset_0_0_0_1px_rgb(29_28_26/0.1)]"><Icon name="plus" size={14} /></span>new workspace
                </button>}
          </div>
        </div>
      )}

      {/* at the page root: the pill's blur would otherwise trap a full-window sheet inside it */}
      {sheet && createPortal(<PasswordSheet mode={sheet.mode} w={sheet.w} act={act} onClose={(ok) => { setSheet(null); if (ok) setOpen(false); }} />, document.body)}
    </div>
  );
}

function MenuItem({ icon, danger, onClick, children }: { icon: string; danger?: boolean; onClick(): void; children: string }) {
  return (
    <button onClick={onClick} className={"flex h-8 items-center gap-2.5 rounded-[10px] px-2 text-left text-[13px] hover:bg-ink/[0.05] " + (danger ? "text-danger" : "text-ink")}>
      <Icon name={icon} size={14} className={danger ? "" : "text-ink-secondary"} />{children}
    </button>
  );
}

function NameField({ initial, placeholder, onDone }: { initial: string; placeholder?: string; onDone(name: string): void }) {
  const [v, setV] = useState(initial), done = useRef(false);
  const finish = (n: string) => { if (done.current) return; done.current = true; onDone(n.trim().slice(0, 40)); };
  return (
    <div className="flex h-10 items-center gap-2.5 rounded-[13px] bg-ink/[0.04] px-2">
      <span className="grid size-7 flex-none place-items-center rounded-[9px] bg-card text-ink-secondary"><Icon name="pencil" size={13} /></span>
      <input autoFocus value={v} maxLength={40} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") finish(v); if (e.key === "Escape") finish(initial); }} onBlur={() => finish(initial ? v : "")}
        className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-ink-tertiary" />
    </div>
  );
}

// ---------- the password sheet ----------
type Mode = "incognito" | "unlock" | "normal";
const COPY: Record<Mode, { title: (n: string) => string; body: string; ok: string; busy: string }> = {
  incognito: { title: (n) => `make “${n}” incognito`, body: "everything in it — widgets and their data, drawings, pictures and videos — is encrypted with this password. it locks when Plane starts or you switch away.", ok: "encrypt and lock", busy: "encrypting…" },
  unlock: { title: (n) => `open “${n}”`, body: "this workspace is incognito. enter its password to open it.", ok: "unlock", busy: "unlocking…" },
  normal: { title: (n) => `make “${n}” normal again`, body: "its files are decrypted and saved as ordinary files again. anyone using this computer can then open it.", ok: "decrypt", busy: "decrypting…" },
};

function PasswordSheet({ mode, w, act, onClose }: { mode: Mode; w: Workspace; act: Act; onClose(ok: boolean): void }) {
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState(""), [show, setShow] = useState(false), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const c = COPY[mode], first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) { e.stopPropagation(); onClose(false); } }; addEventListener("keydown", k, true); return () => removeEventListener("keydown", k, true); }, [busy, onClose]);
  const tooShort = mode === "incognito" && pw.length > 0 && pw.length < 4, mismatch = mode === "incognito" && pw2.length > 0 && pw !== pw2;
  const ready = pw.length > 0 && (mode !== "incognito" || (pw.length >= 4 && pw === pw2));
  const submit = async () => {
    if (!ready || busy) return; setBusy(true); setErr("");
    const url = mode === "unlock" ? `/api/workspaces/${w.id}/unlock` : `/api/workspaces/${w.id}/${mode}`;
    const r = await act(url, "POST", { password: pw, open: mode === "unlock" }, true);
    setBusy(false);
    if (r.error) { setErr(r.error); setPw(""); setPw2(""); setTimeout(() => first.current?.focus(), 0); return; }
    toast(mode === "incognito" ? `“${w.name}” is incognito` : mode === "normal" ? `“${w.name}” is a normal workspace again` : `opened “${w.name}”`);
    onClose(true);
  };
  return (
    <div data-ws-sheet className="fixed inset-0 z-[200] grid place-items-center bg-scrim p-6 backdrop-blur-[2px] animate-fade-in" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose(false)}>
      <form role="dialog" aria-modal="true" aria-label={c.title(w.name)} onSubmit={(e) => { e.preventDefault(); submit(); }} className="sheet-in w-[min(400px,100%)] rounded-[28px] bg-app p-6 pb-5 text-ink shadow-2xl">
        <span className="mb-4 grid size-11 place-items-center rounded-full bg-ink text-app"><Icon name={mode === "normal" ? "unlock" : "lock"} size={19} /></span>
        <h2 className="m-0 text-[17px] leading-6 font-medium tracking-tight">{c.title(w.name)}</h2>
        <p className="mt-1.5 mb-0 text-[14px] leading-5 text-ink-secondary">{c.body}</p>
        <div className="mt-5 flex flex-col gap-2">
          <PwField inputRef={first} value={pw} onChange={setPw} show={show} onShow={() => setShow(!show)} placeholder={mode === "incognito" ? "new password" : "password"} autoComplete={mode === "incognito" ? "new-password" : "current-password"} />
          {mode === "incognito" && <PwField value={pw2} onChange={setPw2} show={show} placeholder="type it again" autoComplete="new-password" />}
        </div>
        <div className={"mt-2 min-h-5 text-[13px] " + (err || tooShort || mismatch ? "text-danger" : "text-ink-tertiary")} aria-live="polite">
          {err || (tooShort ? "use at least 4 characters" : mismatch ? "the two don’t match" : mode === "incognito" ? "there’s no way to recover it if you forget it" : "")}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => onClose(false)} className="h-9 rounded-full bg-card px-4 text-[14px] font-medium hover:bg-raised-hover disabled:opacity-50">cancel</button>
          <button type="submit" disabled={!ready || busy} className="h-9 rounded-full bg-ink px-4 text-[14px] font-medium text-app hover:brightness-95 disabled:opacity-40">{busy ? c.busy : c.ok}</button>
        </div>
      </form>
    </div>
  );
}

function PwField({ value, onChange, show, onShow, placeholder, autoComplete, inputRef }: { value: string; onChange(v: string): void; show: boolean; onShow?(): void; placeholder: string; autoComplete: string; inputRef?: React.Ref<HTMLInputElement> }) {
  return (
    <div className="flex h-11 items-center rounded-[14px] bg-card pr-1.5 pl-4 ring-1 ring-transparent focus-within:ring-ink/20">
      <input ref={inputRef} type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder={placeholder} autoComplete={autoComplete} spellCheck={false} maxLength={512}
        className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-tertiary" />
      {onShow && <button type="button" onClick={onShow} aria-label={show ? "Hide password" : "Show password"} title={show ? "Hide" : "Show"} className="grid size-8 place-items-center rounded-full text-ink-tertiary hover:bg-ink/[0.06] hover:text-ink"><Icon name={show ? "eyeoff" : "eye"} size={16} /></button>}
    </div>
  );
}

// ---------- the lock screen, in place of the canvas ----------
export function LockScreen({ w, act }: { w: Workspace; act: Act }) {
  const [pw, setPw] = useState(""), [show, setShow] = useState(false), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [shake, setShake] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, [w.id]);
  const unlock = async () => {
    if (!pw || busy) return; setBusy(true); setErr("");
    const r = await act(`/api/workspaces/${w.id}/unlock`, "POST", { password: pw }, true);
    setBusy(false);
    if (r.error) { setErr(r.error); setPw(""); setShake(true); setTimeout(() => setShake(false), 400); input.current?.focus(); }
  };
  return (
    <div className="absolute inset-0 grid place-items-center bg-app" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, var(--color-hairline) 1px, transparent 0)", backgroundSize: "24px 24px" }}>
      <form onSubmit={(e) => { e.preventDefault(); unlock(); }} className={"flex w-[min(340px,calc(100%-48px))] flex-col items-center text-center sheet-in " + (shake ? "ws-shake" : "")}>
        <span className="mb-5 grid size-14 place-items-center rounded-full bg-ink text-app shadow-[0_10px_30px_-10px_rgb(29_28_26/0.5)]"><Icon name="lock" size={22} /></span>
        <h1 className="m-0 max-w-full truncate text-[22px] font-medium tracking-tight" title={w.name}>{w.name}</h1>
        <p className="mt-1 mb-6 text-[14px] text-ink-secondary">incognito workspace · enter its password</p>
        <div className="w-full"><PwField inputRef={input} value={pw} onChange={setPw} show={show} onShow={() => setShow(!show)} placeholder="password" autoComplete="current-password" /></div>
        <div className="mt-2 min-h-5 text-[13px] text-danger" aria-live="polite">{err}</div>
        <button type="submit" disabled={!pw || busy} className="mt-3 h-10 w-full rounded-full bg-ink text-[14px] font-medium text-app hover:brightness-95 disabled:opacity-40">{busy ? "unlocking…" : "unlock"}</button>
        <button type="button" onClick={() => act("/api/workspaces/main/open")} className="mt-3 h-9 rounded-full px-4 text-[13px] text-ink-secondary hover:bg-ink/[0.05] hover:text-ink">back to main</button>
      </form>
    </div>
  );
}
