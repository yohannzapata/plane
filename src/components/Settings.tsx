import { useEffect, useState, type ReactNode } from "react";
import { ask } from "../lib/confirm";
import { api } from "../lib/api";
import { subscribe } from "../lib/events";
import { toast } from "../lib/toast";
import { allowBanners, choosePing, permission, ping, PINGS, present, setDone, setSound, useDone, usePing, useSound } from "../lib/notify";
import type { Info, Usage, UsageLine, WidgetDef } from "../types";
import { Icon } from "./Icon";
import { Mascot, colorOf } from "./Mascot";
import { MODEL_LIST, Mark } from "./ModelPicker";
import { PlanCards, usePlanUsage } from "./PlanUsage";

const NAV = [["general", "general", "sliders"], ["models", "models", "model"], ["notifications", "notifications", "bell"], ["apps", "apps", "grid"], ["permissions", "permissions", "shield"], ["usage", "usage", "usage"], ["widgets", "widgets & mods", "cube"], ["advanced", "advanced", "gear"]] as const;
// grouped: about you, about how your chats work, about this app
const GROUPS = [["you", ["general", "notifications", "apps"]], ["your chats", ["models", "permissions"]], ["this app", ["usage", "widgets", "advanced"]]] as const;
const PERMS: Record<string, [string, string]> = {
  acceptEdits: ["Build freely", "Edits files on its own. Anything riskier, like running a command, comes to you as a card in the chat."],
  plan: ["Plan only", "Claude describes what it would do and changes nothing."],
  default: ["Ask for everything", "Every edit and command comes to you as a card first."],
};
const SKINS: [string, string][] = [["grok", "daylight"], ["midnight", "midnight"]];
const money = (n: number) => "$" + n.toFixed(n < 1 ? 3 : 2), tok = (n: number) => (n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n));

// the settings vocabulary: a quiet gray label over a rounded card, the card holding rows
const Section = ({ label, children, note }: { label: string; children: ReactNode; note?: string }) => (
  <section className="mb-6">
    <div className="mb-1.5 flex items-baseline justify-between px-1"><h3 className="m-0 text-[13px] leading-[18px] font-normal text-ink/[0.68]">{label}</h3>{note && <span className="text-[12px] text-ink-tertiary">{note}</span>}</div>
    <div className="flex flex-col gap-px rounded-[20px] bg-card p-1.5">{children}</div>
  </section>
);
const Row = ({ title, desc, children, onClick, on }: { title: ReactNode; desc?: ReactNode; children?: ReactNode; onClick?(): void; on?: boolean }) => {
  const body = (
    <>
      <div className="min-w-0 flex-1"><div className="text-[14px] leading-5">{title}</div>{desc && <div className="mt-0.5 text-[13px] leading-[18px] text-ink-secondary">{desc}</div>}</div>
      {children}
      {on !== undefined && <span className={"grid size-5 flex-none place-items-center rounded-full " + (on ? "bg-ink text-app" : "shadow-[inset_0_0_0_1.5px_rgb(29_28_26/0.18)]")}>{on && <Icon name="check" size={12} />}</span>}
    </>
  );
  const cls = "flex min-h-[52px] w-full items-center gap-4 rounded-[14px] px-3 py-2.5 text-left";
  return onClick ? <button type="button" onClick={onClick} className={cls + " transition-colors hover:bg-ink/[0.035]"}>{body}</button> : <div className={cls}>{body}</div>;
};
/** segmented pills */
const Segmented = ({ value, options, onChange }: { value: string; options: [string, string][]; onChange(v: string): void }) => (
  <div className="flex flex-none gap-0.5">{options.map(([v, label]) => <button key={v} type="button" onClick={() => onChange(v)} className={"h-[26px] rounded-full px-2.5 text-[13px] leading-[18px] " + (value === v ? "bg-ink/[0.06] text-ink" : "text-ink-secondary hover:text-ink")}>{label}</button>)}</div>
);
const Chip = ({ children, onClick, href, download }: { children: ReactNode; onClick?(): void; href?: string; download?: string }) => {
  const cls = "flex h-8 flex-none items-center rounded-full px-3 text-[13px] leading-[18px] text-ink-secondary shadow-[inset_0_0_0_1px_rgb(29_28_26/0.07)] hover:bg-ink/[0.035] hover:text-ink";
  return href ? <a href={href} download={download} className={cls}>{children}</a> : <button type="button" onClick={onClick} className={cls}>{children}</button>;
};
const Kbd = ({ children }: { children: ReactNode }) => <kbd className="rounded-md bg-app px-1.5 py-0.5 font-sans text-[12px] text-ink-secondary shadow-[inset_0_0_0_1px_rgb(29_28_26/0.08)]">{children}</kbd>;

export function Settings({ tab, onTab, onClose, onNewChat }: { tab: string; onTab(t: string): void; onClose(): void; onNewChat(): void }) {
  const [info, setInfo] = useState<Info | null>(null), [usage, setUsage] = useState<Usage | null>(null), [widgets, setWidgets] = useState<WidgetDef[]>([]);
  const [skin, setSkin] = useState(document.documentElement.dataset.skin || "grok");
  const loadInfo = () => api<Info>("/api/info").then(setInfo);
  useEffect(() => { loadInfo(); api<WidgetDef[]>("/api/widgets").then(setWidgets); }, []);
  useEffect(() => { const l = () => api<Usage>("/api/usage").then(setUsage); l(); return subscribe((ev) => { if (ev.type === "ai" && ev.kind === "usage") l(); }); }, []);
  const set = async (p: Record<string, string>) => { const r = await api("/api/settings", "PUT", p); if ((r as any).error) toast((r as any).error); else { toast("Saved"); loadInfo(); } };
  const pickSkin = (s: string) => { setSkin(s); localStorage.setItem("plane.skin", s); document.documentElement.dataset.skin = s; dispatchEvent(new Event("plane-skin")); };
  const cards = usage ? ([["today", usage.today], ["last 7 days", usage.week], ["all time", usage.all]] as const) : [];
  const title = NAV.find(([id]) => id === tab)?.[1] ?? tab;

  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-scrim p-5 backdrop-blur-[2px] animate-fade-in" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label="Settings" className="sheet-in flex h-[min(680px,100%)] w-[min(900px,100%)] overflow-hidden rounded-[28px] bg-app shadow-2xl">
        <nav className="flex w-[210px] flex-none flex-col gap-0.5 bg-ink/[0.025] p-3">
          <div className="px-3 pt-3 pb-4 text-[15px] font-medium tracking-tight">settings</div>
          {GROUPS.map(([group, ids]) => (
            <div key={group} className="mb-3 flex flex-col gap-0.5">
              <div className="px-3 pb-1 text-[13px] text-ink/[0.55]">{group}</div>
              {NAV.filter(([id]) => (ids as readonly string[]).includes(id)).map(([id, label, ic]) => (
                <button key={id} onClick={() => onTab(id)} className={"flex h-9 items-center gap-2.5 rounded-[12px] px-3 text-left text-[14px] transition-colors " + (tab === id ? "bg-ink/[0.07] font-medium text-ink" : "text-ink-secondary hover:bg-ink/[0.04] hover:text-ink")}><Icon name={ic} size={16} />{label}</button>
              ))}
            </div>
          ))}
        </nav>
        <div className="relative min-w-0 flex-1 overflow-y-auto px-8 pt-6 pb-8">
          <button onClick={onClose} aria-label="Close" className={"absolute top-5 right-5 grid size-9 flex-none place-items-center rounded-full text-ink-secondary shadow-[inset_0_0_0_1px_rgb(29_28_26/0.08)] hover:bg-ink/[0.05] hover:text-ink"}><Icon name="x" size={15} /></button>
          <h2 className="m-0 mb-6 pt-1 text-[22px] font-medium tracking-tight">{title}</h2>

          {tab === "general" && <>
            <Section label="appearance">
              <Row title="Theme" desc="Daylight is the light skin, midnight the dark one."><Segmented value={skin} options={SKINS} onChange={pickSkin} /></Row>
            </Section>
            <Section label="shortcuts">
              <Row title="Quick ask" desc="A small prompt appears by your cursor anywhere on your desktop. Enter sends, Esc closes. It remembers what is in memory."><Kbd>Ctrl</Kbd><Kbd>Shift</Kbd></Row>
              <Row title="Open the chat" desc="Opens the chat on the right and puts the cursor in it."><Kbd>Ctrl</Kbd><Kbd>K</Kbd></Row>
            </Section>
            <Section label="about">
              <Row title="Plane" desc="An infinite canvas that Claude extends: ask for a widget, an app or a feature and it appears on the canvas." />
            </Section>
          </>}

          {tab === "notifications" && <NotificationsTab />}

          {tab === "models" && <Section label="model" note="used for new messages">
            {MODEL_LIST.filter((m) => !m.extra).map((m) => <Row key={m.id || "default"} title={<span className="flex items-center gap-2"><Mark provider={m.id.startsWith("codex") ? "codex" : m.id.startsWith("gemini") ? "gemini" : "claude"} size={13} />{m.name}</span>} desc={m.note + (m.id === "codex" || m.id === "gemini" ? ". connect it from a chat’s model picker first" : "")} on={info?.model === m.id} onClick={() => set({ model: m.id })} />)}
          </Section>}

          {tab === "permissions" && <Section label="what Claude may do without asking">
            {(info?.permissions ?? []).map((p) => <Row key={p} title={PERMS[p]?.[0] ?? p} desc={PERMS[p]?.[1]} on={info?.permission === p} onClick={() => set({ permission: p })} />)}
          </Section>}

          {tab === "usage" && <UsageTab usage={usage} />}

          {tab === "widgets" && <Section label="installed" note={widgets.length ? `${widgets.length}` : undefined}>
            {!widgets.length && <Row title="Nothing installed yet" desc="Ask Claude to build a widget, or drop a .plane package on the canvas." />}
            {widgets.map((w) => <Row key={w.id} title={<span className="flex items-center gap-2"><span className="grid size-7 place-items-center rounded-lg bg-app text-[14px]">{w.icon}</span>{w.name}</span>} desc={(w.description || w.id) + (w.mod ? " · includes a mod" : "")}>
              <Chip href={`/api/pack/${encodeURIComponent(w.id)}`} download={w.id + ".plane"}>export</Chip></Row>)}
          </Section>}

          {tab === "advanced" && <>
            <Section label="this computer">
              <Row title="Project folder" desc={<span className="font-mono text-[12px]">{info?.root}</span>} />
              <Row title="Server" desc={<span className="font-mono text-[12px]">{info ? `http://localhost:${info.port}` : ""}</span>} />
              <Row title="Claude Code" desc={<span className="font-mono text-[12px]">{info?.claude}</span>} />
            </Section>
            <Section label="actions">
              <Row title="New chat" desc="Start a fresh conversation."><Chip onClick={onNewChat}>new chat</Chip></Row>
              <Row title="Clear the canvas" desc="Removes every widget from the canvas. Their saved data stays on disk.">
                <Chip onClick={async () => { if (await ask({ title: "clear the canvas?", body: "every widget is removed from the canvas. their saved data stays on disk.", ok: "clear", danger: true })) { await api("/api/board", "PUT", { name: "Untitled", view: { x: 0, y: 0, z: 1 }, items: [] }); toast("Canvas cleared"); } }}><span className="text-danger">clear</span></Chip>
              </Row>
            </Section>
          </>}
        </div>
      </div>
    </div>
  );
}

/** Usage: your real plan limits first (from Claude and ChatGPT themselves), then each chat's share of the last 7 days. */
function UsageTab({ usage }: { usage: Usage | null }) {
  const plan = usePlanUsage(), [all, setAll] = useState(false);
  const chats = usage?.chats ?? [], byCost = chats.some((c) => c.cost > 0);
  const total = chats.reduce((n, c) => n + (byCost ? c.cost : c.tokens), 0) || 1;
  const val = (l: UsageLine) => (byCost ? l.cost : l.tokens), share = (l: UsageLine) => (val(l) / total) * 100;
  const pct = (l: UsageLine) => { const v = share(l); return v >= 1 || v === 0 ? Math.round(v) + "%" : v.toFixed(1) + "%"; };
  const amount = (l: UsageLine) => (byCost ? money(l.cost) : tok(l.tokens));
  const shown = all ? chats : chats.slice(0, 6);
  const line = (l: UsageLine, label: ReactNode, color: string, sub = false) => (
    <div key={(sub ? "r" : "c") + l.id} className="grid min-h-[38px] grid-cols-[minmax(0,1fr)_minmax(80px,1.15fr)_64px_44px] items-center gap-4 px-3 tabular-nums">
      <span className={"flex min-w-0 items-center gap-2.5 " + (sub ? "pl-7 text-[13.5px] text-ink-secondary" : "text-[14px]")}>{label}</span>
      <span className="h-1.5 overflow-hidden rounded-full bg-ink/[0.07]"><span className="block h-full rounded-full" style={{ width: Math.max(1.5, share(l)) + "%", background: color, transition: "width .6s var(--spring)" }} /></span>
      <span className={"text-right " + (sub ? "text-[13px] text-ink-secondary" : "text-[14px] font-medium")}>{amount(l)}</span>
      <span className="text-right text-[13px] text-ink-tertiary">{pct(l)}</span>
    </div>
  );
  return (
    <>
      <Section label="your AI plans" note={plan.busy ? "checking…" : undefined}>
        <div className="p-0.5"><PlanCards data={plan.data} /></div>
      </Section>
      <div className="-mt-4 mb-7 flex items-center gap-3 px-1 text-[12.5px] text-ink-tertiary"><span className="flex-1">Included with the plans you signed in with. Each limit resets on its own.</span><Chip onClick={plan.refresh}>check again</Chip></div>
      <Section label="last 7 days" note={usage ? `${usage.week.runs} ${usage.week.runs === 1 ? "ask" : "asks"} · ${tok(usage.week.input + usage.week.output)} tokens${usage.week.cost ? " · " + money(usage.week.cost) : ""}` : undefined}>
        <div className="py-1.5">
          {!usage ? <div className="h-24 animate-pulse" /> : !chats.length ? <div className="px-3 py-3 text-[13.5px] text-ink-secondary">Nothing sent from Plane this week yet. Each chat shows here with its share once it has worked.</div> : shown.map((c) => [
            line(c, <><Mascot size={20} seed={c.id} /><span className={"truncate " + (c.gone ? "text-ink-tertiary" : "")}>{c.title}</span></>, colorOf(c.id)),
            ...c.routines.map((r) => line(r, <><Icon name="reload" size={13} className="flex-none text-ink-tertiary" /><span className="truncate">{r.name}</span></>, "rgb(128 128 128 / .55)", true)),
          ])}
          {chats.length > 6 && <button onClick={() => setAll(!all)} className="mt-1 ml-1 h-9 rounded-full px-3 text-[13.5px] font-medium hover:bg-ink/[0.05]">{all ? "Show fewer" : `Show all ${chats.length} chats`}</button>}
        </div>
      </Section>
      <p className="m-0 px-1 text-[12px] leading-[17px] text-ink-tertiary">Plan usage is read from Claude and ChatGPT with the sign-in their apps keep on this computer. That sign-in stays on this computer and goes only to the company that issued it.{!byCost && chats.length ? " Shares here are by tokens, since these AIs report no cost." : ""}</p>
    </>
  );
}

/** a small on/off switch */
const Switch = ({ on, disabled, label, onClick }: { on: boolean; disabled?: boolean; label: string; onClick(): void }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick}
    className={"relative h-[22px] w-[38px] flex-none rounded-full transition-colors duration-200 disabled:opacity-40 " + (on ? "bg-ink" : "bg-ink/[0.14]")}>
    <span className={"absolute top-[3px] left-[3px] size-4 rounded-full bg-app shadow-[0_1px_2px_rgb(0_0_0/0.2)] transition-transform duration-200 ease-[cubic-bezier(.16,1,.3,1)] " + (on ? "translate-x-4" : "")} />
  </button>
);

/** Notifications: banners on this computer, a ping, and which ping. */
function NotificationsTab() {
  const done = useDone(), sound = useSound(), chosen = usePing();
  const [perm, setPerm] = useState(permission);
  useEffect(() => { const f = () => setPerm(permission()); addEventListener("focus", f); return () => removeEventListener("focus", f); }, []);
  const blocked = perm === "denied", allowed = perm === "desktop" || perm === "granted";
  const toggleBanners = async () => { if (allowed) return setDone(!done); const p = await allowBanners(); setPerm(p); if (p === "granted") setDone(true); };
  const test = () => present({ id: "test", kind: "done", chat: "", title: "Plane", body: "This is how a finished chat lets you know.", at: Date.now() }, false, () => {});
  return <>
    <Section label="on this computer">
      <Row title={<span className="flex items-center gap-2"><Icon name="bell" size={15} />Desktop notifications</span>}
        desc={blocked ? "Blocked for this page. Allow notifications for Plane in your browser or system settings." : "A banner when a chat finishes while you're elsewhere. Chats that need your OK or couldn't finish always let you know."}>
        <Switch on={allowed && done} disabled={blocked} label="Desktop notifications" onClick={() => void toggleBanners()} />
      </Row>
      <Row title={<span className="flex items-center gap-2"><Icon name="speaker" size={15} />Play a sound</span>} desc="A soft ping with each notification.">
        <Switch on={sound} label="Play a sound" onClick={() => { setSound(!sound); if (!sound) ping(chosen, true); }} />
      </Row>
      {sound && <Row title="Sound" desc="Pick one to hear it.">
        <div className="flex flex-none flex-wrap justify-end gap-0.5">{Object.entries(PINGS).map(([id, p]) => (
          <button key={id} type="button" onClick={() => { choosePing(id); ping(id, true); }}
            className={"h-[26px] rounded-full px-2.5 text-[13px] leading-[18px] " + (chosen === id ? "bg-ink/[0.06] text-ink" : "text-ink-secondary hover:text-ink")}>{p.label}</button>
        ))}</div>
      </Row>}
      <Row title="Try it" desc="Sends a test notification now."><Chip onClick={test}>send a test</Chip></Row>
    </Section>
    <Section label="what lets you know">
      <Row title="A chat finished" desc="Its reply, in a banner. Not for the chat you have open." />
      <Row title="A chat needs your OK" desc="Something Claude wasn't allowed to do on its own is waiting as a card." />
      <Row title="A chat or routine couldn't finish" desc="What went wrong, so you can look." />
      <Row title="Unread count" desc="Chats waiting on you show as a number on Plane's taskbar icon." />
    </Section>
  </>;
}
