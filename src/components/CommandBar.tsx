import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../lib/api";
import { subscribe } from "../lib/events";
import { toast } from "../lib/toast";
import type { AiEvent, ChatSummary } from "../types";
import { Icon } from "./Icon";
import { Mascot } from "./Mascot";
import { Md } from "./Md";

interface Ask { id: string; tool: string; text: string; status: "pending" | "allowed" | "denied" }
const pretty = (t: string) => t.replace(/^mcp__([^_]+(?:_[^_]+)*?)__(\S+)/, (_m, a, b) => `${a.replace(/_/g, " ")} · ${b}`).replace(/[A-Z]:\\[^ ]*\\(plane-2\\)?/i, "");

/**
 * The prompt under the canvas: talk to a chat without opening the panel. What you send goes to the chosen chat;
 * a card rises above the bar while it works (its steps, approvals and the reply), and folds away when you are done.
 * "Open" moves the conversation into the full chat panel.
 */
export function CommandBar({ chats, cur, busyChat, onPick, onOpen, onNew }: { chats: ChatSummary[]; cur: string; busyChat: string | null; onPick(id: string): void; onOpen(): void; onNew(): Promise<void> | void }) {
  const [text, setText] = useState(""), [peek, setPeek] = useState(false), [prompt, setPrompt] = useState("");
  const [steps, setSteps] = useState<string[]>([]), [reply, setReply] = useState<string[]>([]), [asks, setAsks] = useState<Ask[]>([]), [err, setErr] = useState("");
  const [menu, setMenu] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null), chip = useRef<HTMLButtonElement>(null), card = useRef<HTMLDivElement>(null);
  const here = chats.find((c) => c.id === cur), busy = busyChat === cur, title = here?.title || "plane", waiting = !busy && !!here?.waiting;

  // follow what the chosen chat is doing
  useEffect(() => subscribe((ev: AiEvent) => {
    if (ev.type !== "ai" || ev.chat !== cur) return;
    if (ev.kind === "start") { setPeek(true); setErr(""); }
    if (ev.kind === "user" && ev.text) { setPrompt(ev.text); setSteps([]); setReply([]); setAsks([]); }
    if (ev.kind === "tool" && ev.text) setSteps((s) => [...s, pretty(ev.text!)]);
    if (ev.kind === "text" && ev.text) setReply((r) => [...r, ev.text!]);
    if (ev.kind === "err" && ev.text) setErr(ev.text);
    if (ev.kind === "ask" && ev.id && ev.ask) setAsks((a) => [...a, { id: ev.id!, tool: ev.ask!.tool, text: ev.text || "", status: "pending" }]);
    if (ev.kind === "asked" && ev.id) setAsks((a) => a.map((x) => (x.id === ev.id ? { ...x, status: ev.status! } : x)));
  }), [cur]);
  // a different chat starts empty
  useEffect(() => { setPeek(false); setPrompt(""); setSteps([]); setReply([]); setAsks([]); setErr(""); }, [cur]);
  // Ctrl+K focuses the bar; Esc folds the card away
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); e.stopImmediatePropagation(); input.current?.focus(); }
      if (e.key === "Escape" && peek && !busy && document.activeElement !== input.current) setPeek(false);
    };
    addEventListener("keydown", k, true); return () => removeEventListener("keydown", k, true);
  }, [peek, busy]);
  useEffect(() => { const t = input.current; if (t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 120) + "px"; } }, [text]);
  useEffect(() => { card.current?.scrollTo({ top: card.current.scrollHeight }); }, [reply, steps, asks]);

  const send = async () => {
    const p = text.trim(); if (!p) return;
    const r = await fetch("/api/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: p, chat: cur }) });
    if (!r.ok) return toast((await r.json().catch(() => ({}))).error || "Couldn’t send");
    setText(""); setPeek(true);
  };
  const stop = () => fetch("/api/ai/stop", { method: "POST" });
  const answer = async (a: Ask, allow: boolean) => { const r = await api<{ error?: string }>("/api/ai/approve", "POST", { chat: cur, id: a.id, allow }); if (r.error) toast(r.error); };
  const showCard = peek && (prompt || busy || reply.length || err || asks.length);
  const recent = chats.filter((c) => !c.archived).slice(0, 8);

  return (
    <div className="pill-in absolute bottom-4 left-1/2 z-[60] flex w-[min(620px,calc(100%-24px))] -translate-x-1/2 flex-col gap-2">
      {showCard && (
        <div className="sheet-in flex max-h-[min(46vh,420px)] flex-col overflow-hidden rounded-[22px] bg-composer shadow-[0_2px_8px_-1px_rgb(0_0_0/0.06),0_16px_40px_-16px_rgb(0_0_0/0.3)] ring-[0.5px] ring-ink/[0.1]">
          <div className="flex h-11 flex-none items-center gap-2 pr-1.5 pl-3">
            <Mascot size={22} seed={cur} busy={busy} />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{title}</span>
            <button onClick={onOpen} className="press flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink">open chat<Icon name="chev" size={11} /></button>
            <button onClick={() => setPeek(false)} aria-label="Hide" title="Hide (Esc)" className="grid size-7 place-items-center rounded-full text-ink-tertiary hover:bg-ink/[0.06] hover:text-ink"><Icon name="x" size={13} /></button>
          </div>
          <div ref={card} className="min-h-0 flex-1 overflow-y-auto px-3.5 pb-3.5">
            {prompt && <div className="mb-2 flex justify-end"><div className="max-w-[85%] rounded-[16px] rounded-ee-[6px] bg-bubble-user px-3 py-1.5 text-[14px] leading-5 whitespace-pre-wrap text-bubble-user-ink">{prompt}</div></div>}
            {steps.length > 0 && (
              <div className="mb-2 flex items-center gap-1.5 text-[12.5px] text-ink-tertiary">
                {busy ? <i className="size-3 flex-none animate-spin rounded-full border-2 border-ink-tertiary/40 border-t-ink-secondary" /> : <Icon name="check" size={12} className="flex-none text-success" />}
                <span className="truncate">{busy ? "Working · " + steps[steps.length - 1] : `Ran ${steps.length} ${steps.length === 1 ? "step" : "steps"}`}</span>
              </div>
            )}
            {asks.map((a) => (
              <div key={a.id} className="mb-2 rounded-[16px] bg-card px-3 py-2.5">
                <div className="text-[13px] font-medium">Claude wants to use {a.tool}</div>
                <code className="mt-1 block max-h-16 overflow-y-auto font-mono text-[11.5px] break-all text-ink-secondary">{a.text}</code>
                {a.status === "pending"
                  ? <div className="mt-2 flex gap-1.5"><button onClick={() => answer(a, true)} className="press h-7 rounded-full bg-ink px-3 text-[12px] font-medium text-app">allow</button><button onClick={() => answer(a, false)} className="press h-7 rounded-full bg-ink/[0.06] px-3 text-[12px]">don’t allow</button></div>
                  : <div className="mt-1 text-[12px] text-ink-tertiary">{a.status === "allowed" ? "allowed" : "not allowed"}</div>}
              </div>
            ))}
            {reply.length > 0 && <div className="selectable w-fit max-w-full rounded-[16px] rounded-es-[6px] bg-ink/[0.06] px-3 py-[7px] text-[14px] leading-5"><Md text={reply.join("\n\n")} /></div>}
            {busy && !reply.length && !steps.length && <div className="flex w-fit gap-1 rounded-[16px] rounded-es-[6px] bg-ink/[0.06] px-3.5 py-3">{[0, 1, 2].map((d) => <i key={d} className="size-1.5 animate-pulse rounded-full bg-ink-tertiary" style={{ animationDelay: d * 160 + "ms" }} />)}</div>}
            {err && <div className="mt-2 rounded-[14px] bg-danger/[0.07] px-3 py-2 text-[13px] text-danger">{err}</div>}
          </div>
        </div>
      )}

      {/* the bar: which chat, what to ask, send */}
      <div className="flex items-end gap-1.5 rounded-[24px] bg-composer p-[7px] shadow-[0_2px_8px_-1px_rgb(0_0_0/0.06),0_10px_30px_-12px_rgb(0_0_0/0.25)] ring-[0.5px] ring-ink/[0.12] focus-within:ring-ink/[0.24]">
        <button ref={chip} type="button" onClick={() => setMenu(!menu)} title="Which chat this goes to" className="press flex h-[30px] max-w-[150px] flex-none items-center gap-1.5 rounded-full bg-ink/[0.05] pr-2 pl-1 hover:bg-ink/[0.08]">
          <Mascot size={22} seed={cur} busy={busy} /><span className="truncate text-[12.5px] font-medium">{title}</span><Icon name="chev" size={10} className="flex-none -rotate-90 text-ink-tertiary" />
        </button>
        <textarea ref={input} rows={1} value={text} onChange={(e) => { setText(e.target.value); dispatchEvent(new Event("plane-typing")); }}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } if (e.key === "Escape") { (e.target as HTMLTextAreaElement).blur(); setPeek(false); } }}
          onFocus={() => (prompt || reply.length) && setPeek(true)}
          placeholder={busy ? `${title} is working…` : waiting ? "type your answer, or talk about something else" : "ask Claude to build something…"} className="mb-[5px] min-h-5 min-w-0 flex-1 resize-none bg-transparent px-1 text-[14px] leading-5 outline-none placeholder:text-ink-tertiary" />
        {!text && <kbd className="mb-[6px] flex-none rounded-md bg-card px-1.5 py-0.5 font-sans text-[11px] text-ink-tertiary">Ctrl K</kbd>}
        <button type="button" onClick={onOpen} title="Open the full chat" aria-label="Open the full chat" className="grid size-[30px] flex-none place-items-center rounded-full text-ink-secondary hover:bg-ink/[0.06] hover:text-ink"><Icon name="panel" size={15} /></button>
        {busy && !text.trim()
          ? <button type="button" onClick={stop} aria-label="Stop" title="Stop" className="grid size-[30px] flex-none place-items-center rounded-full bg-ink text-app"><Icon name="stop" size={12} /></button>
          : <button type="button" onClick={send} disabled={!text.trim()} aria-label="Send" className="grid size-[30px] flex-none place-items-center rounded-full bg-ink text-app transition disabled:opacity-20"><Icon name="send" size={14} /></button>}
      </div>

      {menu && createPortal(<ChatMenu anchor={chip.current} chats={recent} cur={cur} onClose={() => setMenu(false)} onPick={(id) => { setMenu(false); onPick(id); setTimeout(() => input.current?.focus(), 30); }} onNew={async () => { setMenu(false); await onNew(); setTimeout(() => input.current?.focus(), 60); }} />, document.body)}
    </div>
  );
}

function ChatMenu({ anchor, chats, cur, onClose, onPick, onNew }: { anchor: HTMLElement | null; chats: ChatSummary[]; cur: string; onClose(): void; onPick(id: string): void; onNew(): void }) {
  const box = useRef<HTMLDivElement>(null), r = anchor?.getBoundingClientRect();
  useEffect(() => { const f = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !anchor?.contains(e.target as Node)) onClose(); }; const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("pointerdown", f, true); addEventListener("keydown", k); return () => { removeEventListener("pointerdown", f, true); removeEventListener("keydown", k); }; }, [anchor, onClose]);
  if (!r) return null;
  return (
    <div ref={box} style={{ left: r.left, bottom: innerHeight - r.top + 8 }} className="pop fixed z-[170] w-[250px] rounded-[18px] bg-menu p-1.5 text-ink shadow-2xl ring-1 ring-composer-ring [transform-origin:bottom_left]">
      <div className="px-2.5 pt-1 pb-1.5 text-[12px] text-ink-tertiary">send to</div>
      {chats.map((c) => (
        <button key={c.id} type="button" onClick={() => onPick(c.id)} title={c.waiting ? "Waiting for you: " + c.waiting : undefined} className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2 py-1 text-left hover:bg-menu-hover">
          <Mascot size={24} seed={c.id} />
          <span className="min-w-0 flex-1"><span className="block truncate text-[14px] leading-5">{c.title}</span>{c.waiting && <span className="block truncate text-[12px] leading-4 text-[#c2620a]">Waiting for you: {c.waiting}</span>}</span>
          {c.id === cur ? <Icon name="check" size={14} /> : c.waiting ? <i className="size-2 flex-none rounded-full bg-[#f08c1a]" /> : c.unread ? <i className="size-2 flex-none rounded-full bg-[#2f7cf6]" /> : null}
        </button>
      ))}
      <div className="mx-2 my-1 h-px bg-ink/[0.07]" />
      <button type="button" onClick={onNew} className="flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[14px] text-ink-secondary hover:bg-menu-hover hover:text-ink"><Icon name="plus" size={14} />new chat</button>
    </div>
  );
}
