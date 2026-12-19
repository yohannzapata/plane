import { useSyncExternalStore } from "react";

/**
 * Notifications: when a chat finishes, fails or needs your OK, the server sends a `notify` event;
 * the app shows a desktop banner (the desktop shell draws a native one), plays a soft ping, and counts unread chats on the
 * taskbar icon. Nothing shows for the chat you're looking at. Asks and failures always show; finished replies can be
 * turned off. The pings are Plane's own, made with Web Audio.
 */
export interface Notice { id: string; kind: "done" | "approval" | "failed" | "routine-failed"; chat: string; title: string; body: string; routine?: boolean; at: number }

type Shell = { show(n: { title: string; body: string; chat: string; icon?: string }): Promise<boolean>; badge(count: number, icon?: string): void; onOpen(fn: (chat: string) => void): () => void };
const shell = (): Shell | undefined => (window as any).planeWindow?.notify;

// ---------- preferences (per computer) ----------
const KEYS = { done: "plane.notify.done", sound: "plane.notify.sound", ping: "plane.notify.ping" };
const subs = new Set<() => void>();
const changed = () => subs.forEach((f) => f());
const sub = (f: () => void) => { subs.add(f); const s = (e: StorageEvent) => { if (!e.key || Object.values(KEYS).includes(e.key)) f(); }; addEventListener("storage", s); return () => { subs.delete(f); removeEventListener("storage", s); }; };
const flag = (k: string) => localStorage.getItem(k) !== "0";
export const doneEnabled = () => flag(KEYS.done);
export const soundEnabled = () => flag(KEYS.sound);
export const setDone = (on: boolean) => { localStorage.setItem(KEYS.done, on ? "1" : "0"); changed(); };
export const setSound = (on: boolean) => { localStorage.setItem(KEYS.sound, on ? "1" : "0"); changed(); };
export const useDone = () => useSyncExternalStore(sub, doneEnabled);
export const useSound = () => useSyncExternalStore(sub, soundEnabled);

// ---------- pings ----------
type Note = [freq: number, at: number, len: number, gain?: number];
/** each ping: a few soft sine notes with a quick attack and a gentle tail */
export const PINGS: Record<string, { label: string; notes: Note[] }> = {
  chime: { label: "chime", notes: [[880, 0, 0.5], [1318.5, 0.09, 0.7, 0.8]] },
  drop: { label: "drop", notes: [[1046.5, 0, 0.28], [784, 0.07, 0.45, 0.9]] },
  tick: { label: "tick", notes: [[1760, 0, 0.09, 0.7]] },
  "double tick": { label: "double tick", notes: [[1568, 0, 0.08, 0.7], [1568, 0.11, 0.1, 0.7]] },
  bell: { label: "bell", notes: [[659.3, 0, 0.9], [1318.5, 0, 0.6, 0.35], [987.8, 0.12, 0.8, 0.6]] },
};
export const chosenPing = () => { const p = localStorage.getItem(KEYS.ping) || "chime"; return p in PINGS ? p : "chime"; };
export const choosePing = (p: string) => { if (p in PINGS) { localStorage.setItem(KEYS.ping, p); changed(); } };
export const usePing = () => useSyncExternalStore(sub, chosenPing);
let ctx: AudioContext | null = null;
/** plays a ping at a soft volume (a nudge, not an alarm); `force` plays it even with sounds off (to preview it) */
export function ping(name = chosenPing(), force = false) {
  if (!force && !soundEnabled()) return;
  try {
    ctx ??= new AudioContext(); if (ctx.state === "suspended") void ctx.resume();
    const t0 = ctx.currentTime + 0.01, out = ctx.createGain(); out.gain.value = 0.22; out.connect(ctx.destination);
    for (const [f, at, len, g = 1] of (PINGS[name] || PINGS.chime).notes) {
      const o = ctx.createOscillator(), e = ctx.createGain();
      o.type = "sine"; o.frequency.value = f;
      e.gain.setValueAtTime(0, t0 + at); e.gain.linearRampToValueAtTime(g, t0 + at + 0.008); e.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      o.connect(e).connect(out); o.start(t0 + at); o.stop(t0 + at + len + 0.05);
    }
  } catch { /* no audio: stay quiet */ }
}

// ---------- banners ----------
/** whether this computer can show banners: always in the desktop app; in a browser, once allowed */
export const permission = (): NotificationPermission | "desktop" => (shell() ? "desktop" : typeof Notification === "undefined" ? "denied" : Notification.permission);
/** call from a click: a browser only asks then */
export async function allowBanners() {
  if (shell() || typeof Notification === "undefined") return permission();
  try { return Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission; } catch { return Notification.permission; }
}
const pageBanners = new Map<string, Notification>();
/** shows one notice; `inFront`: the person is looking at that chat right now, so it is already read and nothing shows */
export function present(n: Notice, inFront: boolean, onOpen: (chat: string) => void) {
  if (inFront) return;
  if (n.kind === "done" && !doneEnabled()) return;
  const title = n.kind === "approval" ? `${n.title} · needs you` : n.kind === "done" ? n.title : `${n.title} · didn't finish`;
  const s = shell();
  if (s) { void s.show({ title, body: n.body, chat: n.chat }).then((ok) => { if (ok) ping(); }); return; }
  if (permission() !== "granted") { if (!document.hidden) ping(); return; }
  const b = new Notification(title, { body: n.body, tag: "plane:" + n.chat, silent: true, icon: "/icon.svg" });
  b.onclick = () => { focus(); onOpen(n.chat); b.close(); };
  pageBanners.set(n.chat, b); ping();
}
/** a chat opened: its banner (if this page drew one) goes */
export function withdraw(chat: string) { pageBanners.get(chat)?.close(); pageBanners.delete(chat); }
export const onBannerOpen = (fn: (chat: string) => void) => shell()?.onOpen(fn) ?? (() => {});

// ---------- the taskbar count ----------
let lastBadge = -1;
/** the number of chats waiting on you (unread, or asking for your OK), as a small red count on the taskbar icon */
export function badge(count: number) {
  if (count === lastBadge) return; lastBadge = count;
  const s = shell(); if (!s) { document.title = count ? `(${count}) Plane` : "Plane"; return; }
  if (!count) return s.badge(0);
  const c = document.createElement("canvas"); c.width = c.height = 32;
  const g = c.getContext("2d")!;
  g.fillStyle = "#e5484d"; g.beginPath(); g.arc(16, 16, 15, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#fff"; g.font = `600 ${count > 9 ? 15 : 19}px system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(count > 99 ? "99+" : String(count), 16, 17);
  s.badge(count, c.toDataURL("image/png"));
}
