import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../lib/api";
import { ask } from "../lib/confirm";
import { toast } from "../lib/toast";
import type { ChatSummary, McpServer } from "../types";
import { Mark } from "./Apps";
import { Icon } from "./Icon";
import { Mascot } from "./Mascot";

interface Props {
  chats: ChatSummary[]; cur: string | null; busy: string | null; chatOpen: boolean;
  onOpen(id: string): void; onNew(): void; onDeleted(id: string): void; onApps(): void; onSettings(tab: string): void; onAboutYou(): void; onAddWidget(): void; onProfile(id: string): void; onChanged(): void;
  workspace?: ReactNode; // the workspace chip, beside "plane"
}
const GLASS = "bg-composer/90 shadow-[0_4px_12px_-1px_rgb(29_28_26/0.08),0_2px_4px_-2px_rgb(29_28_26/0.06)] ring-[0.5px] ring-ink/[0.08] backdrop-blur-xl";
const ROUND = "grid size-8 flex-none place-items-center rounded-full text-ink-secondary shadow-[inset_0_0_0_1px_rgb(29_28_26/0.08)] hover:bg-ink/[0.05] hover:text-ink";
const ICONBTN = "grid size-8 place-items-center rounded-full text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink";

/** The only chrome on the canvas: a small floating pill. "plane" opens your chats; the rest are one click away. */
export function Switcher({ chats, cur, busy, chatOpen, onOpen, onNew, onDeleted, onApps, onSettings, onAboutYou, onAddWidget, onProfile, onChanged, workspace }: Props) {
  const [menu, setMenu] = useState<{ c: ChatSummary; x: number; y: number } | null>(null), [renaming, setRenaming] = useState<string | null>(null), [showArchived, setShowArchived] = useState(false);
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [searching, setSearching] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest("[role=alertdialog],[data-chat-menu]")) setOpen(false); };
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("pointerdown", f); addEventListener("keydown", k); return () => { removeEventListener("pointerdown", f); removeEventListener("keydown", k); };
  }, [open]);
  const [linked, setLinked] = useState<McpServer[]>([]);
  useEffect(() => { if (open) api<{ servers?: McpServer[] }>("/api/connections").then((r) => setLinked((r.servers || []).filter((s) => s.enabled && s.status === "ok"))); }, [open]);
  const waiting = chats.filter((c) => c.waiting && !c.archived && !(c.id === cur && chatOpen)).length;
  const archivedCount = chats.filter((c) => c.archived).length;
  const shown = useMemo(() => chats.filter((c) => !!c.archived === showArchived && (!q || (c.title + c.preview).toLowerCase().includes(q.toLowerCase()))), [chats, q, showArchived]);
  const patch = async (c: ChatSummary, body: Record<string, unknown>) => { const r = await api<{ error?: string }>("/api/chats/" + c.id, "PUT", body); if (r.error) toast(r.error); onChanged(); };
  // close the right-click menu on any click elsewhere or Esc
  useEffect(() => { if (!menu) return; const f = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest("[data-chat-menu]")) setMenu(null); }; const k = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null); addEventListener("pointerdown", f, true); addEventListener("keydown", k); return () => { removeEventListener("pointerdown", f, true); removeEventListener("keydown", k); }; }, [menu]);
  const del = async (c: ChatSummary) => {
    if (!(await ask({ title: `delete “${c.title}”?`, body: "the chat, its memory and its routines are removed. this cannot be undone.", ok: "delete", danger: true }))) return;
    const r = await api("/api/chats/" + c.id, "DELETE"); if (r.error) return toast(r.error); onDeleted(c.id);
  };
  const go = (fn: () => void) => () => { setOpen(false); fn(); };
  return (
    <div ref={box} className="absolute top-3 left-3 z-[70] select-none">
      <div className={"flex items-center gap-0.5 rounded-full p-1 " + GLASS}>
        <button onClick={() => setOpen(!open)} aria-expanded={open} className={"flex h-8 items-center gap-1.5 rounded-full pr-2.5 pl-1 transition-colors hover:bg-ink/[0.05] " + (open ? "bg-ink/[0.06]" : "")}>
          <span className="relative flex"><Mascot size={24} busy={!!busy} />{waiting > 0 && !open && <i title={`${waiting} ${waiting === 1 ? "chat is" : "chats are"} waiting for you`} className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-[#f08c1a] ring-2 ring-composer" />}</span>
          <span className="text-[14px] font-medium tracking-tight">plane</span>
          <Icon name="chev" size={12} className={"text-ink-tertiary transition-transform " + (open ? "-rotate-90" : "rotate-90")} />
        </button>
        {workspace && <><span className="mx-0.5 h-4 w-px bg-ink/[0.08]" />{workspace}</>}
        <span className="mx-0.5 h-4 w-px bg-ink/[0.08]" />
        <button onClick={onAddWidget} title="Add a widget" aria-label="Add a widget" className={ICONBTN}><Icon name="plus" size={16} /></button>
        <button onClick={onApps} title="Connect apps" aria-label="Connect apps" className={ICONBTN}><Icon name="cube" size={16} /></button>
        <button onClick={() => onSettings("general")} title="Settings" aria-label="Settings" className={ICONBTN}><Icon name="gear" size={16} /></button>
        {/* buttons that mods add (see src/lib/mods.ts) are drawn here by the canvas */}
        <span id="plane-mod-slot" className="contents" />
      </div>

      {open && (
        <div className={"mt-2 flex max-h-[min(480px,calc(100vh-120px))] w-[268px] flex-col overflow-hidden rounded-[20px] pop [transform-origin:top_left] " + GLASS}>
          {/* the list head: a quiet label, then round search and new buttons */}
          <div className="flex h-11 flex-none items-center gap-1 pr-1.5 pl-3.5">
            {searching
              ? <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setSearching(false), setQ(""))} placeholder="search chats" className="h-8 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-ink-tertiary" />
              : <span className="flex-1 text-[13px] text-ink/[0.68]">chats</span>}
            <button onClick={() => { setSearching(!searching); setQ(""); }} title="Search chats" aria-label="Search chats" className={ROUND + (searching ? " bg-ink/[0.06] text-ink" : "")}><Icon name={searching ? "x" : "search"} size={14} /></button>
            <button onClick={go(onNew)} title="New chat" aria-label="New chat" className={ROUND}><Icon name="plus" size={15} /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
            {!shown.length && <div className="px-3 py-3 text-[13px] text-ink-tertiary">{q ? "no chats match" : "no chats yet"}</div>}
            {shown.map((c) => (
              <div key={c.id} role="button" tabIndex={0} onClick={() => renaming !== c.id && (setOpen(false), onOpen(c.id))} onKeyDown={(e) => e.key === "Enter" && renaming !== c.id && (setOpen(false), onOpen(c.id))}
                onContextMenu={(e) => { e.preventDefault(); setMenu({ c, x: e.clientX, y: e.clientY }); }}
                className={"group relative flex h-[52px] items-center gap-2.5 rounded-[14px] pr-2 pl-1.5 transition-colors " + (c.id === cur && chatOpen ? "bg-ink/[0.06]" : menu?.c.id === c.id ? "bg-ink/[0.04]" : "hover:bg-ink/[0.035]")}>
                <Mascot size={32} seed={c.id} busy={busy === c.id} />
                <span className="min-w-0 flex-1">
                  {renaming === c.id
                    ? <input autoFocus defaultValue={c.title} onClick={(e) => e.stopPropagation()} onBlur={(e) => { const t = e.target.value.trim(); setRenaming(null); if (t && t !== c.title) patch(c, { title: t }); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }} className="block w-full rounded-md bg-app px-1 text-[14px] leading-5 font-medium outline-none ring-1 ring-focus" />
                    : <span className={"flex items-center gap-1 truncate text-[14px] leading-5 " + (c.unread ? "font-semibold" : "font-medium")}>{c.pinned && <span className="flex-none text-[10px] text-ink-tertiary" title="Pinned">◆</span>}<span className="truncate">{c.title}</span></span>}
                  <span title={c.waiting ? "Waiting for you: " + c.waiting : undefined} className={"block truncate text-[12.5px] leading-[17px] " + (busy === c.id ? "text-success" : c.waiting ? "text-[#c2620a]" : c.unread ? "text-ink-secondary" : "text-ink-tertiary")}>{busy === c.id ? "working…" : c.waiting ? "Waiting for you: " + c.waiting : c.preview || "say hi"}</span>
                </span>
                {busy !== c.id && (c.waiting ? <i className="size-2 flex-none rounded-full bg-[#f08c1a]" aria-label="Waiting for you" /> : c.unread && <i className="size-2 flex-none rounded-full bg-[#2f7cf6]" aria-label="Unread" />)}
              </div>
            ))}
            {archivedCount > 0 && <button onClick={() => setShowArchived(!showArchived)} className="mt-1 flex h-8 w-full items-center gap-2 rounded-xl px-2.5 text-[12.5px] text-ink-tertiary hover:bg-ink/[0.035] hover:text-ink-secondary"><Icon name="chev" size={11} className={showArchived ? "rotate-180" : ""} />{showArchived ? "back to chats" : `archived (${archivedCount})`}</button>}
          </div>
          {/* the list foot: you, then a Connect apps pill showing what is connected */}
          <div className="flex flex-none items-center gap-1.5 border-t border-ink/[0.06] p-2">
            <button onClick={go(onAboutYou)} title="About you" aria-label="About you" className={ROUND}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="12" cy="8" r="3.6" /><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6" /></svg></button>
            <button onClick={go(onApps)} className="flex h-8 min-w-0 flex-1 items-center justify-center gap-2 rounded-full text-[13px] font-medium shadow-[inset_0_0_0_1px_rgb(29_28_26/0.08)] hover:bg-ink/[0.04]">
              <span className="truncate">{linked.length ? "Connected apps" : "Connect apps"}</span>
              {linked.length > 0 && <span className="flex flex-none -space-x-1">{linked.slice(0, 3).map((s) => <span key={s.id} className="rounded-[5px] ring-2 ring-composer"><Mark name={s.name} domain={s.domain} size={15} className="rounded-[5px]" /></span>)}</span>}
            </button>
            <button onClick={go(() => onSettings("usage"))} title="Usage" aria-label="Usage" className={ROUND}><Icon name="usage" size={14} /></button>
          </div>
        </div>
      )}
      {menu && createPortal(
        <div data-chat-menu style={{ left: Math.min(menu.x, innerWidth - 236), top: Math.min(menu.y, innerHeight - 380) }} className="pop fixed z-[160] w-[224px] rounded-[18px] bg-menu p-1.5 text-ink shadow-2xl ring-1 ring-composer-ring [transform-origin:top_left]">
          {([
            [menu.c.pinned ? "Unpin" : "Pin", "pin", () => patch(menu.c, { pinned: !menu.c.pinned })],
            [menu.c.unread ? "Mark as read" : "Mark as unread", "dot", () => patch(menu.c, { unread: !menu.c.unread })],
            null,
            ["Rename", "pencil", () => { setOpen(true); setRenaming(menu.c.id); }],
            ["Copy conversation ID", "copy", () => { navigator.clipboard?.writeText(menu.c.id); toast("Copied " + menu.c.id); }],
            ["Chat settings", "gear", () => { setOpen(false); onProfile(menu.c.id); }],
            null,
            [menu.c.archived ? "Unarchive" : "Archive", "archive", () => patch(menu.c, { archived: !menu.c.archived })],
            ["Delete", "trash", () => del(menu.c), true],
          ] as const).map((it, i) => it === null ? <div key={i} className="mx-2 my-1 h-px bg-ink/[0.07]" /> : (
            <button key={it[0]} type="button" onClick={() => { setMenu(null); it[2](); }} className={"flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[14px] hover:bg-menu-hover " + (it[3] ? "text-danger" : "")}>
              <MenuIcon name={it[1]} />{it[0]}
            </button>
          ))}
        </div>, document.body)}
    </div>
  );
}

function MenuIcon({ name }: { name: string }) {
  if (name === "pin") return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="flex-none opacity-70"><path d="M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7" /></svg>;
  if (name === "dot") return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="flex-none opacity-70"><circle cx="12" cy="12" r="4" /><path d="M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0" strokeDasharray="2 3" /></svg>;
  if (name === "archive") return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="flex-none opacity-70"><rect x="3" y="4" width="18" height="5" rx="1.5" /><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" /></svg>;
  return <Icon name={name as any} size={15} className="flex-none opacity-70" />;
}
