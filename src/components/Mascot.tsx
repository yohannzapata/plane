import { useEffect, useRef } from "react";
import { subscribe } from "../lib/events";

// Plane's characters: little pixel creatures, one per chat (original artwork, generated from a seed such as the chat id).
// A body shape, a colour, something on top, two white square eyes. The eyes look at the cursor when it comes close,
// blink now and then, and the body bobs while Claude works and hops when a reply lands.
const G = 16;
const COLORS: [string, string][] = [
  ["#2fcf95", "#1f9e70"], ["#8b6cf6", "#6646d8"], ["#f0609e", "#c8417c"], ["#3b8cf6", "#2467c9"],
  ["#fb923c", "#d8701e"], ["#f5c52a", "#c99b10"], ["#22b8b0", "#178c86"], ["#ef5050", "#c43434"], ["#9bd84a", "#74ad2c"],
];
const hashStr = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

interface Look { body: boolean[][]; top: [number, number][]; topColor: 0 | 1 | 2; color: [string, string]; eyeY: number; eyeGap: number; eyeH: number; feet: boolean }

/** A character's main colour, so things about a chat (like its usage bar) can wear it. */
export const colorOf = (seed: string) => design(seed).color[0];
/** Build one character from a seed: deterministic, so a chat always looks the same. */
function design(seed: string): Look {
  const r = rng(hashStr(seed || "plane")), pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const shape = Math.floor(r() * 5), color = pick(COLORS);
  const body = Array.from({ length: G }, () => Array(G).fill(false));
  const fill = (fn: (x: number, y: number) => boolean) => { for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (fn(x + 0.5, y + 0.5)) body[y][x] = true; };
  // body shapes, centred low so there is room on top
  if (shape === 0) fill((x, y) => Math.hypot(x - 8, (y - 9.5) * 1.05) < 5.6);                                         // round
  if (shape === 1) fill((x, y) => Math.abs(x - 8) < 5.2 && Math.abs(y - 9.5) < 4.8 && Math.hypot(Math.max(0, Math.abs(x - 8) - 3.4), Math.max(0, Math.abs(y - 9.5) - 3)) < 2); // squircle
  if (shape === 2) fill((x, y) => Math.abs(x - 8) < 4.2 && Math.abs(y - 9) < 6 && Math.hypot(Math.max(0, Math.abs(x - 8) - 1.5), Math.max(0, Math.abs(y - 9) - 3.3)) < 2.8); // tall capsule
  if (shape === 3) fill((x, y) => Math.hypot((x - 8) / 1.25, y - 10) < 4.9);                                          // wide bean
  if (shape === 4) fill((x, y) => Math.hypot(x - 8, y - 10) < 5 || (y > 3.5 && y < 10 && Math.abs(x - 8) < (y - 3.5) * 0.8)); // onion drop
  let topY = G; for (let y = 0; y < G; y++) if (body[y].some(Boolean)) { topY = y; break; }
  // something on top
  const top: [number, number][] = [], kind = Math.floor(r() * 6);
  let topColor: 0 | 1 | 2 = 1;
  if (kind === 0) { top.push([8, topY - 1], [8, topY - 2], [9, topY - 3], [10, topY - 3], [11, topY - 4]); topColor = 1; }               // stem with a curl
  if (kind === 1) { top.push([8, topY - 1], [8, topY - 2], [8, topY - 3], [7, topY - 4], [8, topY - 4], [9, topY - 4]); topColor = 2; }  // antenna
  if (kind === 2) { for (const s of [-1, 1]) top.push([8 + s * 3, topY], [8 + s * 3, topY - 1], [8 + s * 4, topY], [8 + s * 4, topY - 1], [8 + s * 4, topY - 2]); topColor = 0; } // ears
  if (kind === 3) { for (const s of [-1, 1]) top.push([8 + s * 3, topY - 1], [8 + s * 4, topY - 2]); topColor = 1; }                     // little horns
  if (kind === 4) { top.push([7, topY - 1], [8, topY - 1], [8, topY - 2], [9, topY - 1], [6, topY - 2], [10, topY - 2]); topColor = 1; }  // tuft
  // kind 5: nothing on top
  const rows = body.map((row) => row.some(Boolean)), lastY = rows.lastIndexOf(true);
  return { body, top, topColor, color, eyeY: Math.round((topY + lastY) / 2) - (shape === 2 ? 1 : 0), eyeGap: shape === 2 ? 2 : r() < 0.5 ? 2 : 4 /* even gaps keep both eyes symmetric */, eyeH: r() < 0.6 ? 2 : 3, feet: r() < 0.4 && lastY < G - 2 };
}

// pointer position, shared by every character
const ptr = { x: -9999, y: -9999 };
if (typeof window !== "undefined") addEventListener("pointermove", (e) => { ptr.x = e.clientX; ptr.y = e.clientY; }, { passive: true });

export function Mascot({ size = 36, busy = false, seed = "plane", tile = false, className = "" }: { size?: number; busy?: boolean; seed?: string; tile?: boolean; readouts?: boolean; className?: string }) {
  const cv = useRef<HTMLCanvasElement>(null), busyRef = useRef(busy); busyRef.current = busy;
  useEffect(() => {
    const c = cv.current!, ctx = c.getContext("2d")!, look = design(seed);
    const dpr = Math.min(2, devicePixelRatio || 1), px = Math.max(1, Math.round((size * dpr) / G));
    c.width = c.height = G * px;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const now = () => performance.now() / 1000;
    const mood = { hop: 0, talk: 0, shake: 0 };
    const un = subscribe((ev: any) => {
      if (ev.type !== "ai") return;
      if (ev.kind === "done") mood.hop = now() + 0.5;
      if (ev.kind === "text") mood.talk = now() + 1.5;
      if (ev.kind === "err") mood.shake = now() + 0.6;
    });
    let raf = 0, lx = 0, ly = 0, t = Math.random() * 10, last = performance.now();
    const [main, dark] = look.color;
    const run = (tm: number) => {
      raf = requestAnimationFrame(run);
      const dt = Math.min(0.05, (tm - last) / 1000); last = tm; t += dt; const s = now();
      // eyes look at the pointer only when it comes close (the quick-ask window is fed the cursor by Electron)
      const rc = c.getBoundingClientRect(), cur = (window as any).__planeCursor || ptr;
      const dx = cur.x - (rc.left + rc.width / 2), dy = cur.y - (rc.top + rc.height / 2), dd = Math.hypot(dx, dy) || 1, near = clamp(dd / 30, 0, 1) * clamp((320 - dd) / 200, 0, 1);
      lx += ((dx / dd) * near - lx) * 0.25; ly += ((dy / dd) * near - ly) * 0.25;
      const working = busyRef.current;
      const bob = mood.hop > s ? -Math.round(Math.sin(((mood.hop - s) / 0.5) * Math.PI) * 2) : working ? (Math.floor(t * 6) % 2 ? -1 : 0) : (Math.floor(t * 1.4) % 2 ? 0 : -0);
      const shake = mood.shake > s ? (Math.floor(t * 30) % 2 ? 1 : -1) : 0;
      const blink = t % 3.7 < 0.12 || (mood.talk > s && Math.floor(t * 8) % 5 === 0);
      ctx.clearRect(0, 0, c.width, c.height);
      const dot = (x: number, y: number, col: string) => { ctx.fillStyle = col; ctx.fillRect((x + shake) * px, (y + bob) * px, px, px); };
      for (const [x, y] of look.top) if (y >= 0) dot(x, y, look.topColor === 0 ? main : look.topColor === 1 ? dark : "#ffffff");
      for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
        if (!look.body[y][x]) continue;
        // a shaded rim on the lower right gives it some volume
        const edge = !look.body[y + 1]?.[x] || !look.body[y]?.[x + 1];
        dot(x, y, edge && (x > 8 || y > look.eyeY + 2) ? dark : main);
      }
      if (look.feet) { const ly2 = look.body.map((r) => r.some(Boolean)).lastIndexOf(true) + 1; dot(6, ly2, dark); dot(9, ly2, dark); }
      // eyes: white squares, a gap apart, shifted toward the cursor
      const ex = Math.round(lx * 1.4), ey = Math.round(ly * 1.2), h = blink ? 1 : look.eyeH, top = look.eyeY - Math.floor(look.eyeH / 2) + (blink ? Math.floor(look.eyeH / 2) : 0);
      for (const side of [-1, 1]) {
        const x0 = 8 + (side < 0 ? -look.eyeGap / 2 - 2 : look.eyeGap / 2) + ex;
        for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < 2; xx++) dot(x0 + xx, top + yy + ey, "#ffffff");
      }
      if (reduced) cancelAnimationFrame(raf);
    };
    raf = requestAnimationFrame(run);
    return () => { cancelAnimationFrame(raf); un(); };
  }, [seed, size]);
  return (
    <span className={"inline-grid flex-none place-items-center " + className} style={{ width: size, height: size, borderRadius: tile ? Math.round(size / 5) : 0, background: tile ? "#04121c" : "transparent" }}>
      <canvas ref={cv} style={{ width: size, height: size, imageRendering: "pixelated" }} aria-hidden />
    </span>
  );
}
