import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { subscribe } from "../lib/events";
import { toast } from "../lib/toast";
import type { AiEvent, Chat, Msg } from "../types";
import { Icon } from "./Icon";
import { Md } from "./Md";
import { Mascot } from "./Mascot";
import { canWindowsDictate, getVoice, listen, speak, stopSpeaking, windowsDictate } from "../lib/voice";

export interface ChatHandle { focus(): void; prefill(t: string): void }
interface Queued { qid: string; text: string }
type Block = { kind: "msg"; m: Msg; i: number } | { kind: "run"; msgs: Msg[]; key: string };

const BAR = "inline-flex size-6 items-center justify-center rounded-[8px] text-ink-secondary hover:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";
const RUN = "-ms-2 flex min-w-0 max-w-full items-center gap-1.5 rounded-[10px] px-2 py-1 text-[13px] text-ink-tertiary transition-colors duration-[120ms] hover:bg-ink/[0.045] hover:text-ink-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";

/** Consecutive tool steps fold into one run; "done" rows are not shown, the working line and the send button say it. */
function blocks(msgs: Msg[]): Block[] {
  const out: Block[] = [];
  msgs.forEach((m, i) => {
    if (m.role === "ok") return;
    const last = out[out.length - 1];
    if (m.role === "tool") { if (last?.kind === "run") last.msgs.push(m); else out.push({ kind: "run", msgs: [m], key: m.id ?? "r" + i }); } else out.push({ kind: "msg", m, i });
  });
  return out;
}
/** A connected app's tool arrives as mcp__linear__list_issues: show it as "linear · list_issues". */
const pretty = (t: string) => t.replace(/^mcp__([^_]+(?:_[^_]+)*?)__(\S+)/, (_m, a, b) => `${a.replace(/_/g, " ")} · ${b}`);
const verb = (t: string) => { const m = t.match(/^mcp__(.+?)__/); return m ? m[1].replace(/_/g, " ") : t.split(/\s+/)[0] || "step"; };
function summary(msgs: Msg[]) {
  const names = [...new Set(msgs.map((m) => verb(m.text)))];
  return `Ran ${msgs.length} ${msgs.length === 1 ? "step" : "steps"}` + (names.length <= 3 ? ` · ${names.join(", ")}` : "");
}

function Actions({ children, side }: { children: ReactNode; side: "user" | "bot" }) {
  return <div className={"absolute top-full z-10 mt-0.5 flex gap-0.5 rounded-[10px] bg-app opacity-0 transition-opacity duration-100 group-hover:opacity-100 focus-within:opacity-100 " + (side === "user" ? "right-0" : "left-0")}>{children}</div>;
}
function CopyButton({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className={BAR} title={ok ? "Copied" : "Copy"} aria-label="Copy" onClick={() => { navigator.clipboard?.writeText(text); setOk(true); setTimeout(() => setOk(false), 1200); }}><Icon name={ok ? "check" : "copy"} size={15} /></button>;
}

function Run({ msgs, live, working }: { msgs: Msg[]; live: boolean; working: boolean }) {
  const [open, setOpen] = useState(false);
  const shown = open || live;
  return (
    <div className="flex flex-col gap-1 animate-fade-in">
      <div className="flex min-w-0 justify-start">
        <button type="button" aria-expanded={shown} onClick={() => !live && setOpen(!open)} className={RUN}>
          {live && working ? <i className="size-3 flex-none animate-spin rounded-full border-2 border-ink-tertiary/40 border-t-ink-secondary" /> : <Icon name="check" size={13} className="flex-none text-success" />}
          <span className="min-w-0 max-w-[480px] truncate leading-5">{live && working ? "Working · " + pretty(msgs[msgs.length - 1].text) : summary(msgs)}</span>
          {!live && <Icon name="chev" size={13} className={"flex-none transition-transform " + (open ? "rotate-90" : "")} />}
        </button>
      </div>
      {shown && <div className="flex flex-col gap-1 ps-3">{msgs.map((m, i) => <div key={m.id ?? i} className="max-w-[88%] truncate font-mono text-[12px] text-ink-tertiary" title={m.text}>{pretty(m.text)}</div>)}</div>}
    </div>
  );
}

/** Claude asks before something risky: a card with lettered choices. Press A or B, or click. */
function AskCard({ m, chat }: { m: Msg; chat: string }) {
  const a = m.ask!, answer = async (allow: boolean) => { const r = await api("/api/ai/approve", "POST", { chat, id: m.id, allow }); if (r.error) toast(r.error); };
  const pending = a.status === "pending";
  useEffect(() => {
    if (!pending) return;
    const k = (e: KeyboardEvent) => { const t = e.target as HTMLElement; if (t.closest("input,textarea,[contenteditable]")) return; if (e.key.toLowerCase() === "a") answer(true); if (e.key.toLowerCase() === "b") answer(false); };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, [pending]); // eslint-disable-line react-hooks/exhaustive-deps
  const Choice = ({ k, label, onClick }: { k: string; label: string; onClick(): void }) => (
    <button type="button" onClick={onClick} className="flex min-h-10 w-full items-center gap-2.5 rounded-[16px] p-[7px] pe-3 text-start text-[14px] leading-5 transition-colors hover:bg-ink/[0.05]">
      <span className="grid size-[26px] flex-none place-items-center rounded-[9px] bg-app text-[12px] font-medium text-ink-secondary shadow-[0_0_0_0.5px_rgb(0_0_0/0.08)]">{k}</span>{label}
    </button>
  );
  return (
    <div className="w-full max-w-[560px] self-start rounded-[24px] bg-card px-4 pt-3.5 pb-2 animate-fade-in">
      <div className="text-[15px] leading-[22px] font-semibold">Claude wants to use {a.tool}</div>
      <code className="mt-1.5 mb-1 block max-h-28 overflow-y-auto rounded-xl bg-app/70 px-2.5 py-2 font-mono text-[12px] break-all text-ink-secondary">{m.text}</code>
      {pending
        ? <div className="-mx-2 flex flex-col gap-px pb-1"><Choice k="A" label="Allow it" onClick={() => answer(true)} /><Choice k="B" label="Don’t allow" onClick={() => answer(false)} /></div>
        : <div className="pt-1 pb-2 text-[13px] text-ink-tertiary">{a.status === "allowed" ? "Allowed. Claude carried on." : "Not allowed."}</div>}
    </div>
  );
}

export const ChatView = forwardRef<ChatHandle, { id: string; busyChat: string | null; onTitle(): void; right?: ReactNode; plus?: { label: string; onSelect(): void }[]; onProfile?(): void }>(function ChatView({ id, busyChat, onTitle, right, plus = [], onProfile }, ref) {
  const [plusOpen, setPlusOpen] = useState(false);
  const [chat, setChat] = useState<Chat | null>(null);
  const [text, setText] = useState("");
  const [queue, setQueue] = useState<Queued[]>([]);
  const [away, setAway] = useState(false);
  const log = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null), pinned = useRef(true), sending = useRef(false);
  const busy = busyChat === id, anyBusy = busyChat !== null;
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus(), prefill: (t) => { setText(t); input.current?.focus(); } }));

  const add = useCallback((m: Msg) => setChat((c) => (c ? { ...c, title: m.role === "user" && c.title === "new chat" ? m.text.replace(/\s+/g, " ").slice(0, 42) : c.title, messages: [...c.messages, m] } : c)), []);
  useEffect(() => { setChat(null); setQueue([]); pinned.current = true; api<Chat>("/api/chats/" + id).then((c) => { if (!(c as any).error) setChat(c); }); setTimeout(() => input.current?.focus()); }, [id]);
  useEffect(() => subscribe((ev: AiEvent) => {
    if (ev.type !== "ai" || ev.chat !== id) return;
    if (ev.kind === "user" || ev.kind === "text" || ev.kind === "tool" || ev.kind === "err") add({ id: ev.id, role: ev.kind === "text" ? "assistant" : (ev.kind as Msg["role"]), text: ev.text || "" });
    if (ev.kind === "ask") add({ id: ev.id, role: "ask", text: ev.text || "", ask: ev.ask });
    if (ev.kind === "asked") setChat((c) => c && { ...c, messages: c.messages.map((m) => (m.id === ev.id && m.ask ? { ...m, ask: { ...m.ask, status: ev.status! } } : m)) });
  }), [id, add]);

  // follow the end of the thread while you are at it; leave you where you are once you scroll up
  const toEnd = useCallback((smooth = false) => { const el = log.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" }); }, []);
  useEffect(() => { if (pinned.current) toEnd(); }, [chat?.messages.length, busy, queue.length, toEnd]);
  const onScroll = () => { const el = log.current; if (!el) return; const gap = el.scrollHeight - el.scrollTop - el.clientHeight; pinned.current = gap < 80; setAway(gap > 160); };
  useEffect(() => { const t = input.current; if (t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 144) + "px"; } }, [text]);

  const post = useCallback(async (prompt: string): Promise<boolean> => {
    sending.current = true; pinned.current = true;
    try {
      const r = await fetch("/api/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt, chat: id }) });
      if (r.ok) return true;
      add({ role: "err", text: (await r.json().catch(() => ({}))).error || "failed" }); return false;
    } finally { sending.current = false; }
  }, [id, add]);

  // a message sent while Claude is working waits in line, and goes when the run ends
  useEffect(() => {
    if (anyBusy || !queue.length || sending.current) return;
    const [next, ...rest] = queue; setQueue(rest); post(next.text);
  }, [anyBusy, queue, post]);

  // ---- voice: the mic dictates; voice mode listens, sends when you pause, reads the reply, then listens again ----
  const [vmode, setVmode] = useState(false), [hearing, setHearing] = useState(false);
  const vmodeRef = useRef(false); vmodeRef.current = vmode;
  const stopListen = useRef<(() => void) | null>(null), speaking = useRef<Promise<void>>(Promise.resolve()), heard = useRef(false);
  const startListening = useCallback(() => {
    input.current?.focus();
    const stop = listen(getVoice(id).lang, (t) => { heard.current = true; setText(t); }, (err) => {
      setHearing(false); stopListen.current = null;
      if (err && err !== "no-speech" && err !== "aborted") { if (canWindowsDictate()) { windowsDictate(); setHearing(true); } else { toast("Voice typing isn’t available here"); setVmode(false); } }
    });
    if (stop) { stopListen.current = stop; setHearing(true); return; }
    if (canWindowsDictate()) { windowsDictate(); setHearing(true); } else { toast("Voice typing isn’t available here"); setVmode(false); }
  }, [id]);
  const mic = () => { if (stopListen.current) { stopListen.current(); return; } startListening(); };
  const toggleVoice = () => { if (vmode) { setVmode(false); setHearing(false); stopListen.current?.(); stopSpeaking(); return; } setVmode(true); startListening(); };
  // read replies aloud (in voice mode, or when "read replies aloud" is on for this chat)
  useEffect(() => subscribe((ev: AiEvent) => {
    if (ev.type !== "ai" || ev.chat !== id) return;
    if (ev.kind === "text" && ev.text && (vmodeRef.current || getVoice(id).speak)) speaking.current = speaking.current.then(() => speak(ev.text!, id));
    if (ev.kind === "done" && vmodeRef.current) speaking.current.then(() => { if (vmodeRef.current) startListening(); });
  }), [id, startListening]);
  useEffect(() => () => { stopListen.current?.(); stopSpeaking(); }, [id]);
  const fit = (el: HTMLTextAreaElement) => { el.style.height = "auto"; el.style.height = Math.min(144, el.scrollHeight) + "px"; };
  useEffect(() => { if (!vmode || !text.trim() || busy) return; const t = setTimeout(() => { if (vmodeRef.current) { setHearing(false); stopListen.current?.(); send(); } }, 1600); return () => clearTimeout(t); }, [text, vmode]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = () => {
    const prompt = text.trim(); if (!prompt) return;
    setText("");
    if (anyBusy) setQueue((q) => [...q, { qid: Math.random().toString(36).slice(2), text: prompt }]); else post(prompt);
  };
  const stop = () => fetch("/api/ai/stop", { method: "POST" });
  const sendNow = (q: Queued) => { setQueue((l) => [q, ...l.filter((x) => x.qid !== q.qid)]); stop(); };
  const editQueued = (q: Queued) => { setQueue((l) => l.filter((x) => x.qid !== q.qid)); setText((t) => (t ? t + "\n" : "") + q.text); input.current?.focus(); };
  // when the last reply asked you something, the composer says you can answer or move on
  const waiting = useMemo(() => { const l = [...(chat?.messages ?? [])].reverse().find((m) => m.role === "assistant" || m.role === "user" || m.role === "ask"); return !!l && (l.role === "ask" ? l.ask?.status === "pending" : l.role === "assistant" && /\?\s*$/.test(l.text.trim().split("\n").slice(-3).join(" ").replace(/[*_`]+/g, ""))); }, [chat]);
  const lastUser = useMemo(() => [...(chat?.messages ?? [])].reverse().find((m) => m.role === "user")?.text, [chat]);
  const retry = () => { if (lastUser && !anyBusy) post(lastUser); };

  const rows = useMemo(() => blocks(chat?.messages ?? []), [chat]);
  const lastRow = rows[rows.length - 1];
  const idle = !busy;

  // who spoke in the row before and after: bubbles from one speaker sit close, and the last one gets the small corner
  const who = (b: Block | undefined) => (!b ? "" : b.kind === "run" ? "bot" : b.m.role === "user" ? "user" : "bot");
  const BUBBLE = "selectable w-fit min-w-9 max-w-[min(35rem,calc(100%-82px))] rounded-[18px] px-3 py-[7px] text-[15px] leading-5";

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* the floating head: a pill with the face and the chat's name, centred over the thread */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex h-14 items-center justify-center px-14">
        <button type="button" onClick={onProfile} title="This chat's profile: model, memory, routines" className="pointer-events-auto flex min-w-0 max-w-full items-center gap-2 rounded-full bg-composer py-[6px] pr-[13px] pl-[6px] shadow-[0_4px_12px_-1px_rgb(29_28_26/0.08),0_2px_4px_-2px_rgb(29_28_26/0.06)] ring-[0.5px] ring-ink/[0.08] transition-shadow hover:shadow-[0_6px_16px_-2px_rgb(29_28_26/0.14),0_2px_4px_-2px_rgb(29_28_26/0.06)]">
          <Mascot size={28} busy={busy} seed={id} />
          <span className="min-w-0 truncate text-[14px] leading-5 font-medium">{chat?.title ?? ""}</span>
        </button>
        <div className="pointer-events-auto absolute top-3 right-3">{right}</div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={log} onScroll={onScroll} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col px-4 pt-16 pb-6">
            {rows.map((b, n) => {
              const same = who(rows[n - 1]) === who(b), tail = who(rows[n + 1]) !== who(b), gap = n === 0 ? "" : same ? "mt-1" : "mt-4";
              if (b.kind === "run") return <div key={b.key} className={gap}><Run msgs={b.msgs} live={busy && b === lastRow} working={busy} /></div>;
              const { m, i } = b;
              if (m.role === "user") return (
                <div key={m.id ?? i} className={"group relative flex flex-col items-end animate-fade-in " + gap}>
                  <div className={BUBBLE + " bg-bubble-user whitespace-pre-wrap text-bubble-user-ink [overflow-wrap:anywhere] " + (tail ? "rounded-ee-[6px]" : "")}>{m.text}</div>
                  <Actions side="user"><CopyButton text={m.text} /><button type="button" className={BAR} title="Edit" aria-label="Edit" onClick={() => { setText(m.text); input.current?.focus(); }}><Icon name="pencil" size={15} /></button></Actions>
                </div>
              );
              if (m.role === "assistant") return (
                <div key={m.id ?? i} className={"group relative flex flex-col items-start animate-fade-in " + gap}>
                  <div className={BUBBLE + " bg-ink/[0.06] [&_p]:leading-[22px] " + (tail ? "rounded-es-[6px]" : "")}><Md text={m.text} /></div>
                  <Actions side="bot"><CopyButton text={m.text} />{idle && i === (chat?.messages.length ?? 0) - 1 && lastUser && <button type="button" className={BAR} title="Try again" aria-label="Try again" onClick={retry}><Icon name="reload" size={15} /></button>}</Actions>
                </div>
              );
              if (m.role === "ask") return <div key={m.id ?? i} className={gap || "mt-0"}><AskCard m={m} chat={id} /></div>;
              return (
                <div key={m.id ?? i} className={"flex max-w-[min(35rem,calc(100%-82px))] items-center gap-2 self-start rounded-[18px] bg-danger/[0.07] px-3 py-[7px] text-[14px] animate-fade-in " + gap}>
                  <span className="text-danger">{m.text}</span>
                  {idle && lastUser && <button type="button" onClick={retry} className="ml-1 flex flex-none items-center gap-1 rounded-full bg-app px-2.5 py-1 text-[12px] font-medium shadow-[0_0_0_0.5px_rgb(0_0_0/0.1)] hover:bg-card"><Icon name="reload" size={12} />retry</button>}
                </div>
              );
            })}
            {busy && lastRow?.kind !== "run" && (
              <div className="mt-3 flex w-fit items-center gap-1 rounded-[18px] rounded-es-[6px] bg-ink/[0.06] px-3.5 py-[13px] animate-fade-in" role="status" aria-label="Claude is working">
                {[0, 1, 2].map((d) => <i key={d} className="size-1.5 animate-pulse rounded-full bg-ink-tertiary" style={{ animationDelay: d * 160 + "ms" }} />)}
              </div>
            )}
          </div>
        </div>
        {away && <button type="button" aria-label="Jump to latest" onClick={() => { pinned.current = true; toEnd(true); }} className="absolute bottom-3 left-1/2 z-10 flex size-8 -translate-x-1/2 items-center justify-center rounded-full bg-composer text-ink shadow-[0_1px_3px_rgb(29_28_26/0.12)] ring-1 ring-composer-ring hover:bg-card"><Icon name="down" size={16} /></button>}
      </div>

      <div className="mx-auto w-full max-w-[760px] px-3 pb-3">
        {queue.length > 0 && (
          <div className="mx-3 -mb-3 flex flex-col gap-1 rounded-t-[18px] bg-card px-3 pt-2 pb-5 animate-fade-in">
            {queue.map((q) => (
              <div key={q.qid} className="flex items-center gap-2 text-[14px]">
                <Icon name="clock" size={14} className="flex-none text-ink-tertiary" />
                <span className="min-w-0 flex-1 truncate" title={q.text}>{q.text}</span>
                <button type="button" onClick={() => sendNow(q)} className="flex-none rounded-md px-1.5 py-0.5 text-[12px] font-medium text-ink-secondary hover:bg-ink/[0.06]" title="Stop what Claude is doing and send this now">send now</button>
                <button type="button" className={BAR} title="Edit" aria-label="Edit" onClick={() => editQueued(q)}><Icon name="pencil" size={14} /></button>
                <button type="button" className={BAR} title="Remove" aria-label="Remove" onClick={() => setQueue((l) => l.filter((x) => x.qid !== q.qid))}><Icon name="trash" size={14} /></button>
              </div>
            ))}
          </div>
        )}
        {vmode && <div className="mb-1.5 flex items-center justify-center gap-2 text-[12px] text-ink-secondary animate-fade-in"><span className="flex h-3 items-end gap-[2px]">{[0, 1, 2, 3].map((i) => <i key={i} className="w-[3px] animate-pulse rounded-full bg-[#1fa971]" style={{ height: 6 + (i % 2) * 6, animationDelay: i * 120 + "ms" }} />)}</span>{busy ? "thinking…" : hearing ? "listening, pause to send" : "speaking…"}</div>}
        {/* the composer: a white pill with a hairline ring, a "+" on the left and a round dark button on the right */}
        <div className="composer-pill relative z-[1] flex items-end gap-2 rounded-[22px] bg-composer px-[9px] pt-[7px] pb-[9px] shadow-[inset_0_0_0_0.5px_rgb(29_28_26/0.12),0_2px_8px_-1px_rgb(0_0_0/0.05),0_1px_2px_rgb(0_0_0/0.04)] hover:shadow-[inset_0_0_0_0.5px_rgb(29_28_26/0.24),0_2px_8px_-1px_rgb(0_0_0/0.05),0_1px_2px_rgb(0_0_0/0.04)] focus-within:shadow-[inset_0_0_0_0.5px_rgb(29_28_26/0.24),0_2px_8px_-1px_rgb(0_0_0/0.05),0_1px_2px_rgb(0_0_0/0.04)]">
          {plus.length > 0 && (
            <div className="relative flex-none">
              <button type="button" aria-label="More" aria-expanded={plusOpen} onClick={() => setPlusOpen(!plusOpen)} className="grid size-7 place-items-center rounded-full bg-ink/[0.06] text-ink/[0.56] shadow-[inset_0_0_0_0.5px_rgb(29_28_26/0.08)] transition-colors hover:bg-ink/10 hover:text-ink"><Icon name="plus" size={16} /></button>
              {plusOpen && <>
                <div className="fixed inset-0 z-30" onPointerDown={() => setPlusOpen(false)} />
                <div className="absolute bottom-9 left-0 z-40 min-w-[200px] rounded-2xl bg-menu p-1.5 shadow-2xl ring-1 ring-composer-ring animate-fade-in">{plus.map((p) => <button key={p.label} type="button" onClick={() => { setPlusOpen(false); p.onSelect(); }} className="block w-full rounded-xl px-3 py-1.5 text-left text-[13px] hover:bg-menu-hover">{p.label}</button>)}</div>
              </>}
            </div>
          )}
          <textarea ref={input} rows={1} value={text} onChange={(e) => { setText(e.target.value); fit(e.target); dispatchEvent(new Event("plane-typing")); }} placeholder={anyBusy ? "Message Claude, it will wait its turn" : waiting ? "Type your answer, or talk about something else" : "Ask Claude to build something"}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } else if (e.key === "Escape" && busy && !text) stop(); }}
            className="mt-[3px] mb-px block max-h-36 min-h-5 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent p-0 text-[14px] leading-5 tracking-[0.01em] outline-none placeholder:text-ink/40" />
          <button type="button" onClick={mic} title={canWindowsDictate() ? "Dictate (Windows voice typing)" : "Dictate"} aria-label="Dictate" className={"grid size-7 flex-none place-items-center rounded-full transition-colors " + (hearing && !vmode ? "bg-danger/10 text-danger" : "text-ink/[0.56] hover:bg-ink/[0.06] hover:text-ink")}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </button>
          {!text.trim() && !busy && <button type="button" onClick={toggleVoice} title={vmode ? "Stop voice mode" : "Voice mode: talk, and hear the reply"} aria-label="Voice mode" className={"grid size-7 flex-none place-items-center rounded-full text-white transition hover:brightness-95 " + (vmode ? "bg-danger" : "bg-[#1fa971]")}>
            {vmode ? <Icon name="stop" size={11} /> : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" /></svg>}
          </button>}
          {busy && !text.trim()
            ? <button onClick={stop} title="Stop (Esc)" aria-label="Stop" className="grid size-7 flex-none place-items-center rounded-full bg-ink text-app transition hover:brightness-[0.88] active:scale-95"><Icon name="stop" size={12} /></button>
            : (text.trim() || busy) && <button onClick={send} disabled={!text.trim()} title={anyBusy ? "Add to the queue" : "Send"} aria-label="Send" className={"grid size-7 flex-none place-items-center rounded-full transition hover:brightness-[0.88] active:scale-95 disabled:opacity-25 " + (anyBusy ? "bg-ink/[0.08] text-ink-secondary" : "bg-ink text-app")}><Icon name={anyBusy ? "clock" : "send"} size={anyBusy ? 13 : 14} /></button>}
        </div>
      </div>
    </div>
  );
});
