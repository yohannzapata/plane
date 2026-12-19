import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { subscribe } from "../lib/events";
import { Md } from "./Md";
import { Icon } from "./Icon";
import { Mascot } from "./Mascot";

/**
 * The quick-ask prompt (tap Ctrl+Shift anywhere): a small pill by your cursor, with the chat's character beside it and the
 * answer opening underneath. The desktop shell keeps this page warm and hidden between uses, so it opens instantly:
 * window.__planeQuickOpen() is called each time it's shown. Enter sends, Esc puts it away.
 */
export function QuickAsk() {
  const [chat, setChat] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [reply, setReply] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null), busyRef = useRef(busy); busyRef.current = busy;
  const hides = useRef(0);
  const hide = () => { document.title = "quick:hide:" + ++hides.current; }; // the shell hides the window when the title says so

  useEffect(() => {
    document.documentElement.classList.add("quick"); document.body.style.background = "transparent"; document.documentElement.style.background = "transparent";
    api<{ chat: string }>("/api/quick").then((r) => setChat(r.chat));
    // shown again: start clean (unless an answer is still coming), and be ready to type
    (window as any).__planeQuickOpen = () => {
      document.documentElement.dataset.skin = localStorage.getItem("plane.skin") || "grok";
      if (!busyRef.current) { setText(""); setReply([]); setErr(""); }
      requestAnimationFrame(() => input.current?.focus());
    };
    input.current?.focus();
  }, []);
  useEffect(() => subscribe((ev) => {
    if (ev.type !== "ai" || ev.chat !== chat) return;
    if (ev.kind === "start") { setBusy(true); setErr(""); }
    if (ev.kind === "text") setReply([ev.text]);
    if (ev.kind === "err") setErr(ev.text);
    if (ev.kind === "done") { setBusy(false); input.current?.focus(); }
  }), [chat]);
  const active = !!(text || reply.length || busy || err);
  useEffect(() => { if (!document.title.startsWith("quick:hide") || active) document.title = active ? "quick:active" : "quick:idle"; }, [active]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); hide(); } }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);

  const send = async () => {
    const prompt = text.trim(); if (!prompt || !chat || busy) return;
    setBusy(true); setReply([]); setErr(""); // show it's working straight away
    const r = await fetch("/api/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt, chat, quick: true }) });
    if (r.ok) setText(""); else { setBusy(false); setErr((await r.json().catch(() => ({}))).error || "couldn't send that"); }
  };

  return (
    <div className="qa flex h-screen flex-col gap-1.5 p-2">
      <div className="qa-row flex flex-none items-center gap-1.5">
        <Mascot size={26} busy={busy} seed={chat || "quick"} className="flex-none" />
        <div className="qa-pill flex h-[34px] min-w-0 flex-1 items-center gap-1.5 rounded-full bg-composer pr-[5px] pl-3.5">
          <input ref={input} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()}
            placeholder={busy ? "thinking…" : "ask anything"} spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-[13px] leading-5 outline-none placeholder:text-ink/40" />
          <button type="button" onClick={send} disabled={!text.trim() || busy} aria-label="Send"
            className="grid size-6 flex-none place-items-center rounded-full bg-ink text-app transition-opacity disabled:opacity-15"><Icon name="send" size={11} /></button>
        </div>
      </div>
      {(reply.length > 0 || err || busy) && (
        <div className="qa-bubble qa-pill ml-8 w-fit max-w-[calc(100%-32px)] min-w-0 flex-none rounded-[14px] rounded-ss-[5px] bg-composer">
          {busy && !reply.length
            ? <span className="flex gap-1 px-3 py-[11px]" role="status" aria-label="Thinking">{[0, 1, 2].map((d) => <i key={d} className="size-1.5 animate-pulse rounded-full bg-ink-tertiary" style={{ animationDelay: d * 160 + "ms" }} />)}</span>
            : <div className="max-h-[132px] overflow-y-auto px-3 py-[7px] text-[13px] leading-[18px]">{reply.map((t, i) => <Md key={i} text={t} />)}{err && <div className="text-danger">{err}</div>}</div>}
        </div>
      )}
    </div>
  );
}
