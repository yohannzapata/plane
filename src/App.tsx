import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./lib/api";
import { subscribe } from "./lib/events";
import { badge, onBannerOpen, present, withdraw, type Notice } from "./lib/notify";
import type { ChatSummary } from "./types";
import { Icon } from "./components/Icon";
import { TitleBar } from "./components/TitleBar";
import { Switcher } from "./components/Switcher";
import { ChatView, type ChatHandle } from "./components/ChatView";
import { ChatProfile } from "./components/ChatProfile";
import { CanvasPane } from "./components/CanvasPane";
import { MemoryPane } from "./components/MemoryPane";
import { Settings } from "./components/Settings";
import { Apps } from "./components/Apps";
import { Popup } from "./components/Popup";
import { CommandBar } from "./components/CommandBar";
import { LockScreen, WorkspaceChip, useWorkspaces } from "./components/Workspaces";

/**
 * Plane's shell, canvas first: the infinite canvas fills the window. The only chrome is a small switcher in the top left,
 * and Claude floats over the canvas on the right (or waits as a pill at the bottom). Each chat has its own profile:
 * model, memory and routines.
 */
export function App() {
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const spaces = useWorkspaces(), space = spaces.current;
  const [busyChat, setBusyChat] = useState<string | null>(null);
  const [cur, setCur] = useState<string | null>(localStorage.getItem("plane.cur"));
  const [settings, setSettingsRaw] = useState<string | null>(null);
  const [apps, setApps] = useState(false), [aboutYou, setAboutYou] = useState(false), [profile, setProfile] = useState(false);
  const setSettings = (t: string | null) => { if (t === "apps") { setApps(true); setSettingsRaw(null); } else setSettingsRaw(t); };
  const [chatOpen, setChatOpenRaw] = useState(localStorage.getItem("plane.chat") !== "0");
  const [chatW, setChatW] = useState(Number(localStorage.getItem("plane.chatw")) || 420);
  const [closing, setClosing] = useState(false);
  // the window can be any size: the chat gives up width as it shrinks, and below 820px it spans the window under the switcher
  const [winW, setWinW] = useState(innerWidth);
  useEffect(() => { const f = () => setWinW(innerWidth); addEventListener("resize", f); return () => removeEventListener("resize", f); }, []);
  const narrow = winW < 820, shownW = Math.max(300, Math.min(chatW, winW - 340));
  const chat = useRef<ChatHandle>(null), curRef = useRef(cur), openRef = useRef(chatOpen);
  curRef.current = cur; openRef.current = chatOpen;
  const setChatOpen = (o: boolean) => { setChatOpenRaw(o); localStorage.setItem("plane.chat", o ? "1" : "0"); };

  const refresh = useCallback(async () => { const r = await api<{ chats: ChatSummary[]; busy: string | null }>("/api/chats"); setChats(r.chats); setBusyChat(r.busy); return r.chats; }, []);
  const open = useCallback((id: string) => { setCur(id); localStorage.setItem("plane.cur", id); setProfile(false); setChatOpen(true); api("/api/chats/" + id, "PUT", { unread: false }).then(() => refresh()); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const create = useCallback(async () => { const c = await api<{ id: string }>("/api/chats", "POST"); await refresh(); open(c.id); setTimeout(() => chat.current?.focus(), 50); }, [refresh, open]);
  const afterDelete = async (id: string) => { const l = await refresh(); if (id === cur) { setProfile(false); if (l.length) open(l[0].id); else await create(); } };

  useEffect(() => { (async () => { const list = await refresh(); if (!cur || !list.some((c) => c.id === cur)) { if (list.length) { setCur(list[0].id); localStorage.setItem("plane.cur", list[0].id); } else { const c = await api<{ id: string }>("/api/chats", "POST"); await refresh(); setCur(c.id); } } })(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => subscribe((ev) => {
    if (ev.type === "ai") { if (ev.kind === "start") setBusyChat(ev.chat); if (ev.kind === "done") { setBusyChat(null); if (ev.chat && (ev.chat !== curRef.current || !openRef.current)) api("/api/chats/" + ev.chat, "PUT", { unread: true }).then(() => refresh()); } if (["start", "done", "user", "text", "ask", "asked"].includes(ev.kind)) refresh(); }
    if (ev.type === "routines") refresh();
    // a chat finished, failed or needs your OK: a banner and a ping, unless you're looking at that chat
    if (ev.type === "notify") present(ev as Notice, document.hasFocus() && openRef.current && curRef.current === ev.chat, open);
  }), [refresh]);
  useEffect(() => onBannerOpen(open), [open]); // clicking a desktop banner opens its chat
  useEffect(() => { if (chatOpen && cur) withdraw(cur); }, [chatOpen, cur]);
  // the taskbar shows how many chats wait on you
  useEffect(() => { badge(chats.filter((c) => !c.archived && (c.unread || c.waiting)).length); }, [chats]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && openRef.current) { e.preventDefault(); setProfile(false); setTimeout(() => chat.current?.focus(), 30); }
      if (e.key === "Escape" && !document.querySelector("[role=alertdialog]")) { setSettingsRaw(null); setAboutYou(false); }
    };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const startResize = (e: React.PointerEvent) => {
    // drag the edge to resize; drag it most of the way to the right and the chat closes (the pill brings it back)
    e.preventDefault(); const x0 = e.clientX, w0 = shownW; let w = w0, raw = w0;
    const move = (ev: PointerEvent) => { raw = w0 + x0 - ev.clientX; w = Math.min(Math.max(raw, 320), innerWidth - 340); setChatW(w); setClosing(raw < 250); };
    const up = () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); setClosing(false);
      if (raw < 250) { setChatW(w0); setChatOpen(false); return; }
      localStorage.setItem("plane.chatw", String(Math.round(w)));
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  };
  const ask = (p: string) => { setProfile(false); setChatOpen(true); setTimeout(() => chat.current?.prefill(p), 30); };
  const addWidget = () => dispatchEvent(new Event("plane-add-widget"));

  return (
    <div className="flex h-full flex-col bg-app text-ink">
      <TitleBar busy={!!busyChat} title={chats.find((c) => c.id === cur)?.title || "plane"} onSettings={() => setSettings("general")} />
      <main className="relative min-h-0 flex-1 overflow-hidden">
        <div className="absolute inset-0">{/* one canvas per workspace; an incognito one that is locked shows its lock screen instead */}
          {space && (space.locked ? <LockScreen w={space} act={spaces.act} /> : <CanvasPane key={space.id} ws={space.id} onAsk={ask} visible compact={chatOpen && !!cur && narrow} />)}</div>

        <Switcher chats={chats} cur={cur} busy={busyChat} chatOpen={chatOpen} onOpen={open} onNew={create} onDeleted={afterDelete}
          onApps={() => setApps(true)} onSettings={setSettings} onAboutYou={() => setAboutYou(true)} onAddWidget={addWidget}
          onProfile={(id) => { open(id); setTimeout(() => setProfile(true), 0); }} onChanged={refresh}
          workspace={<WorkspaceChip state={spaces.state} act={spaces.act} />} />

        {chatOpen && cur ? (
          <aside style={narrow ? { left: 12, top: 60 } : { width: shownW }} className={"absolute top-3 right-3 bottom-3 z-[60] flex flex-col overflow-hidden rounded-[24px] bg-app shadow-[0_12px_40px_-12px_rgb(29_28_26/0.28),0_2px_6px_-2px_rgb(29_28_26/0.08)] ring-[0.5px] ring-ink/[0.1] transition-opacity panel-in " + (closing ? "opacity-40" : "")}>
            {!narrow && <div onPointerDown={startResize} title="Drag to resize, or drag right to close" className="absolute inset-y-6 left-0 z-30 w-2 cursor-col-resize rounded-full hover:bg-accent/25" />}
            {profile
              ? <ChatProfile id={cur} busy={busyChat === cur} onBack={() => setProfile(false)} onDeleted={() => afterDelete(cur)} onTitle={refresh} onSettings={setSettings} />
              : <ChatView ref={chat} id={cur} busyChat={busyChat} onTitle={refresh} onProfile={() => setProfile(true)}
                  plus={[{ label: "add a widget to the canvas", onSelect: addWidget }, { label: "connect apps", onSelect: () => setApps(true) }, { label: "this chat's memory and routines", onSelect: () => setProfile(true) }, { label: "new chat", onSelect: create }]}
                  right={<button onClick={() => setChatOpen(false)} title="Hide the chat" aria-label="Hide the chat" className="no-drag grid size-8 place-items-center rounded-full text-ink-secondary hover:bg-ink/[0.06] hover:text-ink"><Icon name="panel" /></button>} />}
          </aside>
        ) : cur ? (
          <CommandBar chats={chats} cur={cur} busyChat={busyChat}
            onPick={(id) => { setCur(id); localStorage.setItem("plane.cur", id); api("/api/chats/" + id, "PUT", { unread: false }).then(() => refresh()); }}
            onOpen={() => { setProfile(false); setChatOpen(true); setTimeout(() => chat.current?.focus(), 60); }}
            onNew={async () => { const c = await api<{ id: string }>("/api/chats", "POST"); await refresh(); setCur(c.id); localStorage.setItem("plane.cur", c.id); }} />
        ) : null}
      </main>
      {apps && <Apps onClose={() => setApps(false)} />}
      {aboutYou && <Popup title="about you" sub="notes every chat reads, and the quick-ask prompt too. each chat also keeps its own memory in its profile." onClose={() => setAboutYou(false)}><MemoryPane /></Popup>}
      {settings && <Settings tab={settings} onTab={setSettings} onClose={() => setSettings(null)} onNewChat={() => { setSettings(null); create(); }} />}
    </div>
  );
}
