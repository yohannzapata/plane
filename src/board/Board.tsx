import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Box, type Pt, add, arrowGeo, boxOf, brushHits, center, contains, dist, drawCenterline, geoOutline, hits, inPoly, pageBox, pt, rotate, shapeOutline, strokePath, sub, toLocal, toPage } from "./geometry";
import { type ArrowShape, canResize, canRotate, type DrawShape, type GeoShape, lockedAspect, MIN_H, MIN_W, NOTE, type NoteShape, SELECT, type Shape, STROKE, type Term, type TextShape, uid, FONT_SIZE, hasText } from "./model";
import { guidesFor, type Guides, snapMove, snapValue } from "./snap";
import { ArrowView, DrawView, GeoView, ImageView, NoteView, TextView } from "./shapes";
import type { Store, Tool } from "./store";
import { ContextMenu, type MenuState, Rail, StylePanel } from "./ui";
import { VideoView } from "./video";
import { catalog, WidgetView } from "./widget";

type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
type Drag =
  | { kind: "pan"; sx: number; sy: number; cam: { x: number; y: number; z: number } }
  | { kind: "pending"; start: Pt; sx: number; sy: number; hit: string | null; hollow: string | null; shift: boolean; alt: boolean; wasSelected: boolean; only?: boolean }
  | { kind: "translate"; start: Pt; orig: Map<string, Shape>; box: Box | null; cands: Box[] }
  | { kind: "brush"; start: Pt; base: string[] }
  | { kind: "resize"; handle: Handle; start: Pt; orig: Map<string, Shape>; box: Box; single: Shape | null; cands: Box[] }
  | { kind: "rotate"; center: Pt; a0: number; orig: Map<string, Shape> }
  | { kind: "geo"; start: Pt; id: string | null }
  | { kind: "arrow"; start: Pt; id: string | null; line: boolean }
  | { kind: "arrow-end"; id: string; which: "start" | "end" | "bend" }
  | { kind: "draw"; id: string; origin: Pt; last: Pt }
  | { kind: "erase"; last: Pt; marked: Set<string> }
  | { kind: "laser" };

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const CURSOR: Record<Handle, number> = { n: 90, ne: 45, e: 0, se: 135, s: 90, sw: 45, w: 0, nw: 135 };
const cursorFor = (deg: number) => { const a = ((Math.round(deg / 45) * 45) % 180 + 180) % 180; return a === 0 ? "ew-resize" : a === 45 ? "nesw-resize" : a === 90 ? "ns-resize" : "nwse-resize"; };
const isTyping = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (e.tagName === "INPUT" || e.tagName === "TEXTAREA" || e.tagName === "SELECT" || e.isContentEditable); };
const modal = () => !!document.querySelector("[role=dialog],[role=alertdialog],[data-ws-sheet]");

export interface BoardProps { store: Store; skin: string; compact?: boolean; onFiles(files: File[], at: Pt): void }

/**
 * Plane's canvas. An infinite page you pan and zoom, with shapes drawn on it: pen strokes, shapes, arrows, text, notes,
 * pictures, videos and widgets. Everything here is Plane's own (no third-party canvas).
 */
export function Board({ store, skin, compact, onFiles }: BoardProps) {
  useSyncExternalStore(store.subscribe, () => store.version);
  const view = useRef<HTMLDivElement>(null), drag = useRef<Drag | null>(null), file = useRef<HTMLInputElement>(null);
  const [ov, setOv] = useState<{ brush?: Box; marked?: string[]; target?: string | null; laser?: { p: Pt; t: number }[]; guides?: Guides }>({});

  const [menu, setMenu] = useState<MenuState | null>(null);
  const space = useRef(false), lastDown = useRef({ t: 0, x: 0, y: 0 }), laserTrail = useRef<{ p: Pt; t: number }[]>([]);
  const dark = skin === "midnight";
  store.dark = dark;
  const cam = store.camera, z = cam.z;
  const rect = () => view.current!.getBoundingClientRect();
  const toPagePt = (e: { clientX: number; clientY: number }) => store.screenToPage(pt(e.clientX, e.clientY), rect());
  const toScreen = (p: Pt) => pt((p.x + cam.x) * z, (p.y + cam.y) * z);

  // ---------- finding things under the pointer ----------
  const shapeAt = useCallback((p: Pt, opts: { arrowsToo?: boolean; except?: string } = {}) => {
    const tol = 6 / store.camera.z, list = store.list();
    for (let i = list.length - 1; i >= 0; i--) { const s = list[i]; if (s.id === opts.except || (!opts.arrowsToo && s.type === "arrow" && false)) continue; if (hits(s, p, tol, store.get)) return s; }
    return null;
  }, [store]);
  /** the smallest hollow shape around a point: a click inside it selects it, a drag from inside starts a box selection */
  const hollowAt = (p: Pt) => { let best: Shape | null = null, area = Infinity; for (const s of store.list()) if (s.type === "geo" && s.fill === "none" && !s.text && inPoly(toLocal(s, p), geoOutline(s.geo, s.w, s.h)) && s.w * s.h < area) { best = s; area = s.w * s.h; } return best; };
  /** what an arrow end would stick to */
  const bindAt = (p: Pt, except?: string) => { const list = store.list(); for (let i = list.length - 1; i >= 0; i--) { const s = list[i]; if (s.type === "arrow" || s.id === except || s.locked) continue; const l = toLocal(s, p); if (s.type === "geo" ? inPoly(l, geoOutline(s.geo, s.w, s.h)) : s.type === "draw" ? false : l.x >= 0 && l.y >= 0 && l.x <= s.w && l.y <= s.h) return s; } return null; };
  const term = (p: Pt, target: Shape | null, precise: boolean): Term => { if (!target) return { x: p.x, y: p.y }; const l = toLocal(target, p); return { x: p.x, y: p.y, bind: { id: target.id, nx: precise ? l.x / Math.max(1, target.w) : 0.5, ny: precise ? l.y / Math.max(1, target.h) : 0.5 } }; };

  // ---------- the selection frame ----------
  const sel = store.selection(), single = sel.length === 1 ? sel[0] : null;
  const showFrame = sel.length > 0 && !store.editing && !(single && single.type === "arrow");
  const frame = (() => {
    if (!showFrame) return null;
    if (single) { const corners = [pt(0, 0), pt(single.w, 0), pt(single.w, single.h), pt(0, single.h)].map((q) => toScreen(toPage(single, q))); return { corners, rot: single.rot, box: { x: single.x, y: single.y, w: single.w, h: single.h } }; }
    const b = store.boxOf(store.selected)!; const corners = [pt(b.x, b.y), pt(b.x + b.w, b.y), pt(b.x + b.w, b.y + b.h), pt(b.x, b.y + b.h)].map(toScreen); return { corners, rot: 0, box: b };
  })();
  const resizable = sel.length > 0 && sel.every((s) => canResize(s) && !s.locked) && !(single && single.type === "arrow");
  const rotatable = sel.length > 0 && sel.every((s) => (canRotate(s) || s.type === "arrow") && !s.locked) && !sel.some((s) => s.type === "widget");
  const handlePts = (): Record<Handle, Pt> | null => { if (!frame) return null; const [a, b, c, d] = frame.corners, m = (p: Pt, q: Pt) => pt((p.x + q.x) / 2, (p.y + q.y) / 2); return { nw: a, n: m(a, b), ne: b, e: m(b, c), se: c, s: m(c, d), sw: d, w: m(d, a) }; };
  /** which handle (or rotation zone) a screen point is on */
  const handleAt = (sx: number, sy: number): { h: Handle; rotate: boolean } | null => {
    const hp = handlePts(); if (!hp || !frame) return null; const p = pt(sx, sy), [a, , c] = frame.corners, cx = (a.x + c.x) / 2, cy = (a.y + c.y) / 2;
    const small = dist(frame.corners[0], frame.corners[2]) < 36;
    if (resizable) for (const h of ["nw", "ne", "se", "sw"] as Handle[]) if (dist(p, hp[h]) < 9) return { h, rotate: false };
    if (resizable && !small) for (const h of ["n", "e", "s", "w"] as Handle[]) { const ends = h === "n" ? [hp.nw, hp.ne] : h === "e" ? [hp.ne, hp.se] : h === "s" ? [hp.se, hp.sw] : [hp.sw, hp.nw]; if (segD(p, ends[0], ends[1]) < 5) return { h, rotate: false }; }
    if (rotatable) for (const h of ["nw", "ne", "se", "sw"] as Handle[]) { const q = hp[h], out = pt(q.x - cx, q.y - cy), l = Math.hypot(out.x, out.y) || 1, zone = pt(q.x + (out.x / l) * 14, q.y + (out.y / l) * 14); if (dist(p, zone) < 13 && dist(p, q) >= 7) return { h, rotate: true }; }
    return null;
  };
  const arrowHandles = (s: ArrowShape) => { const g = arrowGeo(s, store.get); return { start: toScreen(g.a), end: toScreen(g.b), bend: toScreen(g.mid) }; };

  // ---------- lining things up ----------
  /** what a moving selection can line up with: everything else near the view (arrows follow their shapes, so not them) */
  const snapTargets = (moving: Set<string>): Box[] => {
    const v = rect(), c = store.camera, vw = v.width / c.z, vh = v.height / c.z, view = { x: -c.x - vw / 2, y: -c.y - vh / 2, w: vw * 2, h: vh * 2 };
    const out: Box[] = [];
    for (const s of store.list()) {
      if (moving.has(s.id) || s.type === "arrow") continue;
      const b = store.boxOf([s.id]); if (b && b.x < view.x + view.w && b.x + b.w > view.x && b.y < view.y + view.h && b.y + b.h > view.y) out.push(b);
    }
    return out;
  };
  const translating = (ids: string[], start: Pt): Drag => {
    const orig = new Map(ids.map((id) => [id, store.get(id)!]).filter(([, s]) => s) as [string, Shape][]);
    return { kind: "translate", start, orig, box: store.boxOf([...orig.keys()]), cands: snapTargets(new Set(orig.keys())) };
  };
  const SNAP = 6; // screen pixels: close enough to snap

  // ---------- pointer ----------
  const startPan = (e: React.PointerEvent) => { drag.current = { kind: "pan", sx: e.clientX, sy: e.clientY, cam: { ...store.camera } }; store.busy = "panning"; };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 2) return;
    setMenu(null);
    // the canvas keeps focus moves to itself: whatever had focus (the prompt, a text being edited) lets go now, and the
    // mouse-down that follows can't steal focus from a text box this press opens
    (document.activeElement as HTMLElement | null)?.blur?.();
    e.preventDefault();
    view.current!.setPointerCapture(e.pointerId);
    if (store.editing) { store.endEdit(); }
    const p = toPagePt(e), r = rect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    const now = performance.now(), dbl = now - lastDown.current.t < 320 && Math.hypot(e.clientX - lastDown.current.x, e.clientY - lastDown.current.y) < 6;
    lastDown.current = { t: now, x: e.clientX, y: e.clientY };
    if (e.button === 1 || space.current || store.tool === "hand") return startPan(e);
    const tool = store.tool;

    if (tool === "select") {
      // arrow ends and bend
      if (single && single.type === "arrow" && !single.locked) { const hs = arrowHandles(single); for (const w of ["start", "end", "bend"] as const) if (dist(pt(sx, sy), hs[w]) < 10) { store.begin(); drag.current = { kind: "arrow-end", id: single.id, which: w }; return; } }
      const h = handleAt(sx, sy);
      if (h && frame) {
        const orig = new Map(store.selection().map((s) => [s.id, s]));
        store.begin();
        if (h.rotate) { const c = center(frame.box); const cc = single ? center(single) : c; drag.current = { kind: "rotate", center: cc, a0: Math.atan2(p.y - cc.y, p.x - cc.x), orig }; store.busy = "rotating"; }
        else { drag.current = { kind: "resize", handle: h.h, start: p, orig, box: frame.box, single, cands: snapTargets(new Set(orig.keys())) }; store.busy = "resizing"; }
        return;
      }
      const hit = shapeAt(p), hollow = hit ? null : hollowAt(p);
      if (dbl && hit && hasText(hit) && !hit.locked) { store.startEdit(hit.id); drag.current = null; return; }
      if (dbl && !hit && !hollow) { createText(p); return; }
      if (hit && hit.locked) { drag.current = { kind: "pending", start: p, sx: e.clientX, sy: e.clientY, hit: null, hollow: null, shift: e.shiftKey, alt: false, wasSelected: false }; return; }
      const wasSelected = !!hit && store.selected.includes(hit.id);
      if (hit && !wasSelected) store.select(e.shiftKey ? [...store.selected, hit.id] : [hit.id]);
      drag.current = { kind: "pending", start: p, sx: e.clientX, sy: e.clientY, hit: hit?.id ?? null, hollow: hollow?.id ?? null, shift: e.shiftKey, alt: e.altKey, wasSelected, only: wasSelected && store.selected.length === 1 };
      return;
    }
    if (tool === "geo") { drag.current = { kind: "geo", start: p, id: null }; return; }
    if (tool === "arrow" || tool === "line") { drag.current = { kind: "arrow", start: p, id: null, line: tool === "line" }; return; }
    if (tool === "text") { const hit = shapeAt(p); if (hit && hit.type === "text") store.startEdit(hit.id); else createText(p); return; }
    if (tool === "note") { const id = uid(), st = store.style; store.begin(); store.put({ id, type: "note", x: p.x - NOTE / 2, y: p.y - NOTE / 2, w: NOTE, h: NOTE, rot: 0, z: store.topZ() + 1, opacity: st.opacity, text: "", color: st.color, size: st.size, font: st.font, align: st.align } as NoteShape); if (!store.toolLock) store.setTool("select"); store.startEdit(id); return; }
    if (tool === "draw" || tool === "highlight") {
      const id = uid(), st = store.style, pen = e.pointerType === "pen";
      store.begin();
      store.put({ id, type: "draw", x: p.x, y: p.y, w: 1, h: 1, rot: 0, z: store.topZ() + 1, opacity: st.opacity, points: [[0, 0, pen ? e.pressure : 0.5]], color: st.color, fill: st.fill, dash: tool === "highlight" ? "solid" : st.dash, size: st.size, pen, highlight: tool === "highlight", closed: false } as DrawShape);
      drag.current = { kind: "draw", id, origin: p, last: p }; store.busy = "drawing"; return;
    }
    if (tool === "eraser") { drag.current = { kind: "erase", last: p, marked: new Set() }; eraseAlong(p, p); return; }
    if (tool === "laser") { drag.current = { kind: "laser" }; laserTrail.current.push({ p, t: now }); runLaser(); return; }
  };

  const createText = (p: Pt) => {
    const id = uid(), st = store.style, fs = FONT_SIZE[st.size];
    store.begin();
    store.put({ id, type: "text", x: p.x, y: p.y - fs * 0.68, w: 8, h: fs * 1.35, rot: 0, z: store.topZ() + 1, opacity: st.opacity, text: "", color: st.color, size: st.size, font: st.font, align: st.align === "middle" ? "start" : st.align, auto: true } as TextShape);
    if (!store.toolLock) store.setTool("select");
    store.startEdit(id);
  };

  const eraseAlong = (a: Pt, b: Pt) => {
    const d = drag.current; if (!d || d.kind !== "erase") return;
    const tol = 5 / store.camera.z, steps = Math.max(1, Math.ceil(dist(a, b) / (4 / store.camera.z)));
    for (let i = 0; i <= steps; i++) { const q = pt(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps); for (const s of store.list()) if (!s.locked && s.type !== "widget" && !d.marked.has(s.id) && hits(s, q, tol, store.get)) d.marked.add(s.id); /* widgets hold an app's data: only Delete removes them */ }
    setOv((o) => ({ ...o, marked: [...d.marked] }));
  };
  const laserRun = useRef(0);
  const runLaser = () => {
    if (laserRun.current) return;
    const tick = () => { const now = performance.now(); laserTrail.current = laserTrail.current.filter((q) => now - q.t < 900); setOv((o) => ({ ...o, laser: [...laserTrail.current] })); if (laserTrail.current.length || drag.current?.kind === "laser") laserRun.current = requestAnimationFrame(tick); else laserRun.current = 0; };
    laserRun.current = requestAnimationFrame(tick);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current, r = view.current ? rect() : null; if (!r) return;
    const p = toPagePt(e), sx = e.clientX - r.left, sy = e.clientY - r.top;
    if (!d) { hover(p, sx, sy); return; }
    switch (d.kind) {
      case "pan": { const c = d.cam; store.setCamera({ x: c.x + (e.clientX - d.sx) / c.z, y: c.y + (e.clientY - d.sy) / c.z, z: c.z }); return; }
      case "pending": {
        if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
        if (d.hit) {
          // a drag from a shape moves the selection; with Alt it moves a copy
          let ids = store.selected; store.begin();
          if (d.alt) { const copies = duplicate(ids, pt(0, 0)); ids = copies; }
          drag.current = translating(ids, d.start); store.busy = "translating";
        } else { drag.current = { kind: "brush", start: d.start, base: d.shift ? store.selected : [] }; if (!d.shift) store.select([]); store.busy = "brushing"; }
        onPointerMove(e); return;
      }
      case "translate": {
        let dx = p.x - d.start.x, dy = p.y - d.start.y;
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        // line up with what's around it (hold Ctrl to place freely)
        if (d.box && !e.ctrlKey && !e.metaKey) {
          const moved = { ...d.box, x: d.box.x + dx, y: d.box.y + dy }, sn = snapMove(moved, d.cands, SNAP / store.camera.z);
          if (!(e.shiftKey && dx === 0)) dx += sn.dx; if (!(e.shiftKey && dy === 0)) dy += sn.dy;
          const fin = { ...d.box, x: d.box.x + dx, y: d.box.y + dy };
          setOv((o) => ({ ...o, guides: guidesFor(fin, d.cands, sn.eq) }));
        } else if (ov.guides) setOv((o) => ({ ...o, guides: undefined }));
        const moving = new Set(d.orig.keys()), out: Shape[] = [];
        for (const s of d.orig.values()) {
          if (s.type === "arrow") { const g = arrowGeo(s, store.get); const mv = (t: Term, at: Pt): Term => (t.bind && moving.has(t.bind.id) ? t : { x: (t.bind ? at.x : t.x) + dx, y: (t.bind ? at.y : t.y) + dy }); out.push({ ...s, start: mv(s.start, g.a), end: mv(s.end, g.b) }); }
          else out.push({ ...s, x: s.x + dx, y: s.y + dy });
        }
        store.put(...out); return;
      }
      case "brush": {
        const b = boxOf([d.start, p]); setOv((o) => ({ ...o, brush: b }));
        const ids = store.list().filter((s) => !s.locked && brushHits(s, b, store.get)).map((s) => s.id);
        store.select([...new Set([...d.base, ...ids])]); return;
      }
      case "resize": {
        // the edge you drag snaps to the edges and centres around it (not while turned, and not with Ctrl)
        let q = p;
        const one = d.single;
        if (!e.ctrlKey && !e.metaKey && (!one || !one.rot)) {
          const thr = SNAP / store.camera.z, h = d.handle;
          const sx = h.includes("e") || h.includes("w") ? snapValue(p.x, d.cands, "x", thr) : 0, sy = h.includes("n") || h.includes("s") ? snapValue(p.y, d.cands, "y", thr) : 0;
          q = pt(p.x + sx, p.y + sy);
        }
        resize(d, q, e.shiftKey, e.altKey);
        const b = store.boxOf(store.selected);
        setOv((o) => ({ ...o, guides: b && !e.ctrlKey && !e.metaKey ? guidesFor(b, d.cands) : undefined }));
        return;
      }
      case "rotate": {
        let da = Math.atan2(p.y - d.center.y, p.x - d.center.x) - d.a0;
        if (e.shiftKey) da = Math.round(da / (Math.PI / 12)) * (Math.PI / 12);
        const out: Shape[] = [];
        for (const s of d.orig.values()) {
          if (s.type === "arrow") { const g = arrowGeo(s, store.get); const rt = (t: Term, at: Pt): Term => { const q = rotate(t.bind ? at : pt(t.x, t.y), da, d.center); return t.bind && d.orig.has(t.bind.id) ? t : { x: q.x, y: q.y }; }; out.push({ ...s, start: rt(s.start, g.a), end: rt(s.end, g.b) }); continue; }
          const c = rotate(center(s), da, d.center); out.push({ ...s, x: c.x - s.w / 2, y: c.y - s.h / 2, rot: normAngle(s.rot + da) });
        }
        store.put(...out); return;
      }
      case "geo": {
        if (!d.id && Math.hypot(p.x - d.start.x, p.y - d.start.y) * store.camera.z < 4) return;
        let b = boxOf([d.start, p]);
        if (e.shiftKey) { const m = Math.max(b.w, b.h); b = { x: p.x < d.start.x ? d.start.x - m : d.start.x, y: p.y < d.start.y ? d.start.y - m : d.start.y, w: m, h: m }; }
        if (e.altKey) b = { x: d.start.x - b.w, y: d.start.y - b.h, w: b.w * 2, h: b.h * 2 };
        if (!d.id) { d.id = uid(); store.begin(); store.put(newGeo(d.id, b)); store.busy = "resizing"; }
        else store.patch(d.id, { x: b.x, y: b.y, w: Math.max(1, b.w), h: Math.max(1, b.h) });
        return;
      }
      case "arrow": {
        if (!d.id && Math.hypot(p.x - d.start.x, p.y - d.start.y) * store.camera.z < 4) return;
        const st = store.style, target = d.line ? null : bindAt(p);
        setOv((o) => ({ ...o, target: target?.id ?? null }));
        if (!d.id) {
          d.id = uid(); store.begin();
          const startTarget = d.line ? null : bindAt(d.start);
          store.put({ id: d.id, type: "arrow", x: 0, y: 0, w: 0, h: 0, rot: 0, z: store.topZ() + 1, opacity: st.opacity, start: term(d.start, startTarget, e.ctrlKey), end: term(p, target, e.ctrlKey), bend: 0, color: st.color, dash: st.dash, size: st.size, font: st.font, headStart: d.line ? "none" : st.headStart, headEnd: d.line ? "none" : st.headEnd, text: "", line: d.line } as ArrowShape);
          store.busy = "drawing";
        } else store.patch<ArrowShape>(d.id, { end: term(p, target?.id === (store.get(d.id) as ArrowShape).start.bind?.id ? null : target, e.ctrlKey) });
        return;
      }
      case "arrow-end": {
        const s = store.get(d.id) as ArrowShape; if (!s) return;
        if (d.which === "bend") { const g = arrowGeo(s, store.get), m = pt((g.a.x + g.b.x) / 2, (g.a.y + g.b.y) / 2), dv = sub(g.b, g.a), l = Math.hypot(dv.x, dv.y) || 1, n = pt(-dv.y / l, dv.x / l); let bend = (p.x - m.x) * n.x + (p.y - m.y) * n.y; if (Math.abs(bend) < 8 / store.camera.z) bend = 0; store.patch<ArrowShape>(d.id, { bend }); return; }
        const target = s.line ? null : bindAt(p, d.id), other = d.which === "start" ? s.end : s.start;
        setOv((o) => ({ ...o, target: target?.id ?? null }));
        store.patch<ArrowShape>(d.id, { [d.which]: term(p, target && target.id !== other.bind?.id ? target : null, e.ctrlKey) } as any);
        return;
      }
      case "draw": {
        if (dist(p, d.last) * store.camera.z < 1.2) return;
        d.last = p;
        const s = store.get(d.id) as DrawShape, pen = e.pointerType === "pen";
        let pts = [...s.points, [p.x - d.origin.x, p.y - d.origin.y, pen ? e.pressure : 0.5]];
        if (e.shiftKey && pts.length > 2) pts = [pts[0], pts[pts.length - 1]]; // shift: a straight stroke
        store.put({ ...s, points: pts }); return;
      }
      case "erase": eraseAlong(d.last, p); d.last = p; return;
      case "laser": laserTrail.current.push({ p, t: performance.now() }); return;
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current; drag.current = null; store.busy = "";
    try { view.current?.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (!d) return;
    switch (d.kind) {
      case "pending":
        // a click: on a selected shape, pick just it; inside a hollow shape, pick that; on nothing, clear
        // clicking the one selected note, shape or text again starts typing in it
        if (d.hit && d.only && !d.shift) { const h = store.get(d.hit); if (h && !h.locked && (h.type === "note" || h.type === "geo" || h.type === "text")) { store.startEdit(d.hit); break; } }
        if (d.hit && d.wasSelected) store.select(d.shift ? store.selected.filter((id) => id !== d.hit) : [d.hit]);
        else if (!d.hit && d.hollow) store.select(d.shift ? [...store.selected, d.hollow] : [d.hollow]);
        else if (!d.hit && !d.shift) store.select([]);
        break;
      case "translate": case "resize": setOv((o) => ({ ...o, guides: undefined })); store.commit(); break;
      case "rotate": case "arrow-end": store.commit(); break;
      case "brush": setOv((o) => ({ ...o, brush: undefined })); break;
      case "geo": {
        if (!d.id) { d.id = uid(); store.begin(); store.put(newGeo(d.id, { x: d.start.x - 50, y: d.start.y - 50, w: 100, h: 100 })); }
        store.commit(); finishCreate(d.id); break;
      }
      case "arrow": setOv((o) => ({ ...o, target: null })); if (d.id) { store.commit(); finishCreate(d.id); } break;
      case "draw": {
        const s = store.get(d.id) as DrawShape; if (!s) break;
        // tidy the stroke: points start at 0,0 and the box fits them; a stroke that ends where it began is closed
        const xs = s.points.map((q) => q[0]), ys = s.points.map((q) => q[1]), mx = Math.min(...xs), my = Math.min(...ys);
        const pts = s.points.map(([x, y, pr]) => [x - mx, y - my, pr]);
        const first = pt(pts[0][0], pts[0][1]), last = pt(pts[pts.length - 1][0], pts[pts.length - 1][1]);
        const closed = !s.highlight && pts.length > 8 && dist(first, last) < STROKE[s.size] * 3 + 6 / store.camera.z;
        store.put({ ...s, points: pts, x: s.x + mx, y: s.y + my, w: Math.max(1, Math.max(...xs) - mx), h: Math.max(1, Math.max(...ys) - my), closed });
        store.commit(); break;
      }
      case "erase": if (d.marked.size) store.transact(() => store.remove(...d.marked)); setOv((o) => ({ ...o, marked: [] })); break;
    }
    if (d.kind === "pan" || d.kind === "laser") return;
  };
  const finishCreate = (id: string) => { if (!store.toolLock) store.setTool("select"); store.select([id]); };

  const newGeo = (id: string, b: Box): GeoShape => { const st = store.style; return { id, type: "geo", x: b.x, y: b.y, w: Math.max(1, b.w), h: Math.max(1, b.h), rot: 0, z: store.topZ() + 1, opacity: st.opacity, geo: st.geo, color: st.color, fill: st.fill, dash: st.dash, size: st.size, font: st.font, align: st.align, text: "" }; };

  const hover = (p: Pt, sx: number, sy: number) => {
    let cursor = "";
    if (space.current || store.tool === "hand") cursor = "grab";
    else if (store.tool === "select") {
      const h = handleAt(sx, sy);
      if (h) cursor = h.rotate ? "alias" : cursorFor(CURSOR[h.h] + ((frame?.rot ?? 0) * 180) / Math.PI);
      const s = h ? null : shapeAt(p);
      if (store.hovered !== (s?.id ?? null)) { store.hovered = s?.id ?? null; store.emit(); }
    } else if (store.tool === "eraser") cursor = "cell"; else if (store.tool === "text") cursor = "text"; else cursor = "crosshair";
    if (view.current && view.current.style.cursor !== cursor) view.current.style.cursor = cursor;
  };

  // ---------- resizing ----------
  const resize = (d: Extract<Drag, { kind: "resize" }>, p: Pt, shift: boolean, alt: boolean) => {
    const h = d.handle, hx = h.includes("w") ? -1 : h.includes("e") ? 1 : 0, hy = h.includes("n") ? -1 : h.includes("s") ? 1 : 0;
    if (d.single && d.single.type !== "arrow") {
      const s = d.single, l = toLocal(s, p), keep = shift || lockedAspect(s) || (s.type === "draw" && false);
      // work in the shape's own (unrotated) frame: the opposite side stays put
      let x0 = 0, y0 = 0, x1 = s.w, y1 = s.h;
      if (hx < 0) x0 = l.x; if (hx > 0) x1 = l.x; if (hy < 0) y0 = l.y; if (hy > 0) y1 = l.y;
      if (alt) { if (hx) { const c = s.w / 2, dx = Math.abs(l.x - c); x0 = c - dx; x1 = c + dx; } if (hy) { const c = s.h / 2, dy = Math.abs(l.y - c); y0 = c - dy; y1 = c + dy; } }
      let w = Math.abs(x1 - x0), hh = Math.abs(y1 - y0);
      const minW = s.type === "widget" ? MIN_W : 4, minH = s.type === "widget" ? MIN_H : 4;
      if (keep) { const k = hx && hy ? Math.max(w / s.w, hh / s.h) : hx ? w / s.w : hh / s.h; w = s.w * k; hh = s.h * k; if (hx && !hy) { y0 = (s.h - hh) / 2; y1 = y0 + hh; } if (hy && !hx) { x0 = (s.w - w) / 2; x1 = x0 + w; } if (hx < 0) x0 = x1 - w * Math.sign(x1 - x0 || 1); if (hy < 0) y0 = y1 - hh * Math.sign(y1 - y0 || 1); if (hx > 0) x1 = x0 + w * Math.sign(x1 - x0 || 1); if (hy > 0) y1 = y0 + hh * Math.sign(y1 - y0 || 1); }
      w = Math.max(minW, w); hh = Math.max(minH, hh);
      const lx = Math.min(x0, x1), ly = Math.min(y0, y1), flipX = x1 < x0, flipY = y1 < y0;
      const c = toPage(s, pt(lx + w / 2, ly + hh / 2));
      const next: any = { ...s, x: c.x - w / 2, y: c.y - hh / 2, w, h: s.type === "text" ? s.h : hh };
      if (s.type === "text") next.auto = false;
      if (s.type === "draw") next.points = s.points.map(([x, y, pr]) => [flipX ? w - (x * w) / s.w : (x * w) / s.w, flipY ? hh - (y * hh) / s.h : (y * hh) / s.h, pr]);
      store.put(next); return;
    }
    // several shapes: scale them all about the opposite side of their shared box
    const b = d.box, ax = hx < 0 ? b.x + b.w : hx > 0 ? b.x : b.x + b.w / 2, ay = hy < 0 ? b.y + b.h : hy > 0 ? b.y : b.y + b.h / 2;
    let sxk = hx ? (p.x - ax) / ((hx > 0 ? b.x + b.w : b.x) - ax) : 1, syk = hy ? (p.y - ay) / ((hy > 0 ? b.y + b.h : b.y) - ay) : 1;
    if (shift || [...d.orig.values()].some(lockedAspect)) { const k = hx && hy ? Math.max(Math.abs(sxk), Math.abs(syk)) : hx ? Math.abs(sxk) : Math.abs(syk); sxk = k * Math.sign(sxk || 1); syk = k * Math.sign(syk || 1); }
    const sc = (q: Pt) => pt(ax + (q.x - ax) * sxk, ay + (q.y - ay) * syk), ks = Math.abs(sxk), kt = Math.abs(syk), out: Shape[] = [];
    for (const s of d.orig.values()) {
      if (s.type === "arrow") { const g = arrowGeo(s, store.get); const f = (t: Term, at: Pt): Term => (t.bind && d.orig.has(t.bind.id) ? t : (() => { const q = sc(t.bind ? at : pt(t.x, t.y)); return { x: q.x, y: q.y }; })()); out.push({ ...s, start: f(s.start, g.a), end: f(s.end, g.b), bend: s.bend * Math.min(ks, kt) }); continue; }
      const c = sc(center(s)), w = Math.max(s.type === "widget" ? MIN_W : 2, s.w * ks), hh = s.type === "note" || s.type === "text" ? s.h : Math.max(s.type === "widget" ? MIN_H : 2, s.h * kt);
      const next: any = { ...s, x: c.x - w / 2, y: c.y - hh / 2, w: s.type === "note" ? s.w : w, h: hh };
      if (s.type === "note") { next.x = c.x - s.w / 2; }
      if (s.type === "text") next.auto = false;
      if (s.type === "draw") next.points = s.points.map(([x, y, pr]) => [(sxk < 0 ? s.w - x : x) * ks, (syk < 0 ? s.h - y : y) * kt, pr]);
      out.push(next);
    }
    store.put(...out);
  };

  // ---------- duplicate / copy / paste ----------
  const duplicate = (ids: string[], offset: Pt) => {
    const map = new Map<string, string>(); ids.forEach((id) => map.set(id, uid()));
    let zTop = store.topZ();
    const copies = ids.map((id) => store.get(id)!).filter(Boolean).sort((a, b) => a.z - b.z).map((s) => {
      const n: any = { ...s, id: map.get(s.id)!, z: ++zTop, x: s.x + offset.x, y: s.y + offset.y };
      if (s.type === "arrow") { const re = (t: Term): Term => (t.bind && map.has(t.bind.id) ? { ...t, x: t.x + offset.x, y: t.y + offset.y, bind: { ...t.bind, id: map.get(t.bind.id)! } } : { x: t.x + offset.x, y: t.y + offset.y }); n.start = re(s.start); n.end = re(s.end); }
      if (s.type === "widget") return null; // a widget is one instance of an app with its own data: not copied here
      return n as Shape;
    }).filter(Boolean) as Shape[];
    store.put(...copies); store.select(copies.map((c) => c.id)); return copies.map((c) => c.id);
  };
  const clip = useRef<Shape[]>([]);
  const copy = () => { const ss = store.selection().filter((s) => s.type !== "widget"); if (!ss.length) return false; clip.current = ss; navigator.clipboard?.writeText("plane-shapes:" + JSON.stringify(ss)).catch(() => {}); return true; };
  const pasteShapes = (ss: Shape[]) => {
    if (!ss.length) return;
    const b = boxOf(ss.flatMap((s) => { const q = pageBox(s, (id) => ss.find((x) => x.id === id) ?? store.get(id)); return [pt(q.x, q.y), pt(q.x + q.w, q.y + q.h)]; }));
    const r = rect(), vc = store.screenToPage(pt(r.left + r.width / 2, r.top + r.height / 2), r);
    const inView = contains({ x: -store.camera.x, y: -store.camera.y, w: r.width / store.camera.z, h: r.height / store.camera.z }, center(b));
    const off = inView ? pt(16, 16) : sub(vc, center(b));
    const map = new Map(ss.map((s) => [s.id, uid()]));
    let zTop = store.topZ();
    const out = ss.map((s) => { const n: any = { ...s, id: map.get(s.id), z: ++zTop, x: s.x + off.x, y: s.y + off.y }; if (s.type === "arrow") { const re = (t: Term): Term => (t.bind && map.has(t.bind.id) ? { ...t, x: t.x + off.x, y: t.y + off.y, bind: { ...t.bind, id: map.get(t.bind.id)! } } : { x: t.x + off.x, y: t.y + off.y }); n.start = re(s.start); n.end = re(s.end); } return n as Shape; });
    store.transact(() => store.put(...out)); store.select(out.map((s) => s.id));
    clip.current = out;
  };

  // ---------- keyboard, wheel, clipboard ----------
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.key === " " && !isTyping(e.target) && !modal()) { if (!space.current) { space.current = true; if (view.current) view.current.style.cursor = "grab"; } if (e.target === document.body) e.preventDefault(); }
      if (isTyping(e.target) || modal() || store.editing) return;
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      const run = (f: () => void) => { e.preventDefault(); f(); };
      if (mod && k === "z") return run(() => (e.shiftKey ? store.redo() : store.undo()));
      if (mod && k === "y") return run(() => store.redo());
      if (mod && k === "a") return run(() => { store.setTool("select"); store.select(store.list().filter((s) => !s.locked).map((s) => s.id)); });
      if (mod && k === "d") return run(() => store.transact(() => duplicate(store.selected, pt(16, 16))));
      if (mod && (k === "=" || k === "+")) return run(() => zoomBy(1.25));
      if (mod && k === "-") return run(() => zoomBy(0.8));
      if (mod && k === "0") return run(() => resetZoom());
      if (mod) return;
      if (e.shiftKey && k === "!" || (e.shiftKey && e.code === "Digit1")) return run(() => zoomToFit());
      if (e.shiftKey && (k === "@" || e.code === "Digit2")) return run(() => zoomToSelection());
      if (e.shiftKey && (k === ")" || e.code === "Digit0")) return run(() => resetZoom());
      if (e.shiftKey && k === "l") return run(() => toggleLock());
      if (k === "delete" || k === "backspace") return run(() => store.transact(() => store.remove(...store.selected.filter((id) => !store.get(id)?.locked))));
      if (k === "escape") return run(() => { if (store.selected.length) store.select([]); else store.setTool("select"); });
      if (k === "enter" && single && hasText(single)) return run(() => store.startEdit(single.id));
      if (k.startsWith("arrow") && store.selected.length) return run(() => { const n = e.shiftKey ? 10 : 1, dx = k === "arrowleft" ? -n : k === "arrowright" ? n : 0, dy = k === "arrowup" ? -n : k === "arrowdown" ? n : 0; store.transact(() => store.put(...store.selection().filter((s) => !s.locked).map((s) => (s.type === "arrow" ? { ...s, start: s.start.bind ? s.start : { x: s.start.x + dx, y: s.start.y + dy }, end: s.end.bind ? s.end : { x: s.end.x + dx, y: s.end.y + dy } } : { ...s, x: s.x + dx, y: s.y + dy })))); });
      if (k === "]" || k === "[") return run(() => arrange(k === "]" ? (e.shiftKey ? "front" : "forward") : e.shiftKey ? "back" : "backward"));
      const tools: Record<string, Tool | [Tool, string]> = { v: "select", h: "hand", d: "draw", b: "draw", p: "draw", e: "eraser", a: "arrow", l: "line", t: "text", n: "note", k: "laser", r: ["geo", "rectangle"], o: ["geo", "ellipse"] };
      if (e.shiftKey && k === "d") return run(() => store.setTool("highlight"));
      const t = tools[k]; if (t && !e.altKey) return run(() => { if (Array.isArray(t)) { store.style = { ...store.style, geo: t[1] as any }; store.setTool(t[0]); } else store.setTool(t); });
    };
    const ku = (e: KeyboardEvent) => { if (e.key === " ") { space.current = false; if (view.current) view.current.style.cursor = ""; } };
    const onCopy = (e: ClipboardEvent) => { if (isTyping(e.target) || modal() || store.editing) return; if (copy()) e.preventDefault(); };
    const onCut = (e: ClipboardEvent) => { if (isTyping(e.target) || modal() || store.editing) return; if (copy()) { e.preventDefault(); store.transact(() => store.remove(...store.selected)); } };
    const onPaste = (e: ClipboardEvent) => {
      if (isTyping(e.target) || modal() || store.editing) return;
      const dt = e.clipboardData; if (!dt) return;
      const files = [...dt.files].filter((f) => /^(image|video)\//.test(f.type));
      const r = rect(), at = store.screenToPage(pt(r.left + r.width / 2, r.top + r.height / 2), r);
      if (files.length) { e.preventDefault(); onFiles(files, at); return; }
      const text = dt.getData("text/plain");
      if (text.startsWith("plane-shapes:")) { e.preventDefault(); try { pasteShapes(JSON.parse(text.slice(13))); } catch { /* not ours */ } return; }
      if (text.trim()) { e.preventDefault(); const id = uid(), st = store.style; store.transact(() => store.put({ id, type: "text", x: at.x - 100, y: at.y - 16, w: 200, h: 32, rot: 0, z: store.topZ() + 1, opacity: 1, text: text.slice(0, 20000), color: st.color, size: st.size, font: st.font, align: "start", auto: text.length < 80 } as TextShape)); store.select([id]); }
    };
    addEventListener("keydown", kd); addEventListener("keyup", ku); addEventListener("copy", onCopy); addEventListener("cut", onCut); addEventListener("paste", onPaste);
    return () => { removeEventListener("keydown", kd); removeEventListener("keyup", ku); removeEventListener("copy", onCopy); removeEventListener("cut", onCut); removeEventListener("paste", onPaste); };
  });
  useEffect(() => {
    const el = view.current!;
    const wheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest(".pb-ui")) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) { const c = store.camera; store.zoomAt(e.clientX - r.left, e.clientY - r.top, c.z * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0085))); return; }
      const c = store.camera, dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX, dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
      store.setCamera({ x: c.x - dx / c.z, y: c.y - dy / c.z, z: c.z });
    };
    el.addEventListener("wheel", wheel, { passive: false }); return () => el.removeEventListener("wheel", wheel);
  }, [store]);

  // ---------- commands (menu and keys) ----------
  const viewSize = () => { const r = rect(); return { w: r.width, h: r.height }; };
  const zoomBy = (k: number) => { const s = viewSize(); store.zoomAt(s.w / 2, s.h / 2, store.camera.z * k); };
  const resetZoom = () => { const s = viewSize(), c = store.camera, px = s.w / 2 / c.z - c.x, py = s.h / 2 / c.z - c.y; store.animateTo({ x: s.w / 2 - px, y: s.h / 2 - py, z: 1 }); };
  const zoomToFit = () => { const b = store.boxOf(store.list().map((s) => s.id)); if (b) store.zoomTo(b, viewSize(), { maxZ: 1 }); };
  const zoomToSelection = () => { const b = store.boxOf(store.selected); if (b) store.zoomTo(b, viewSize(), { maxZ: 2 }); };
  const toggleLock = () => { const ss = store.selection(); if (!ss.length) return; const lock = !ss.every((s) => s.locked); store.transact(() => store.put(...ss.map((s) => ({ ...s, locked: lock })))); if (lock) store.select([]); };
  const arrange = (how: "front" | "forward" | "backward" | "back") => {
    const ids = new Set(store.selected); if (!ids.size) return;
    const list = store.list(), sel = list.filter((s) => ids.has(s.id)), rest = list.filter((s) => !ids.has(s.id));
    let order: Shape[];
    if (how === "front") order = [...rest, ...sel]; else if (how === "back") order = [...sel, ...rest];
    else { order = [...list]; const step = how === "forward" ? 1 : -1; const idx = (s: Shape) => order.indexOf(s); const seq = how === "forward" ? [...sel].reverse() : sel; for (const s of seq) { const i = idx(s), j = i + step; if (j < 0 || j >= order.length || ids.has(order[j].id)) continue; [order[i], order[j]] = [order[j], order[i]]; } }
    store.transact(() => store.put(...order.map((s, i) => (s.z === i + 1 ? s : { ...s, z: i + 1 })).filter((s, i) => s !== order[i])));
  };
  const commands = { undo: () => store.undo(), redo: () => store.redo(), copy, cut: () => { if (copy()) store.transact(() => store.remove(...store.selected)); }, paste: async () => { try { const t = await navigator.clipboard.readText(); if (t.startsWith("plane-shapes:")) return pasteShapes(JSON.parse(t.slice(13))); } catch { /* fall back */ } pasteShapes(clip.current); }, duplicate: () => store.transact(() => duplicate(store.selected, pt(16, 16))), remove: () => store.transact(() => store.remove(...store.selected)), arrange, toggleLock, zoomToFit, zoomToSelection, resetZoom, selectAll: () => store.select(store.list().filter((s) => !s.locked).map((s) => s.id)), edit: (id: string) => store.startEdit(id) };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault(); if (store.editing) store.endEdit();
    const p = toPagePt(e), hit = shapeAt(p);
    if (hit && !store.selected.includes(hit.id)) store.select([hit.id]); else if (!hit) store.select([]);
    const r = rect(); setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, target: hit?.id ?? null });
  };
  const onDrop = (e: React.DragEvent) => { const files = [...e.dataTransfer.files].filter((f) => /^(image|video)\//.test(f.type)); if (!files.length) return; e.preventDefault(); onFiles(files, toPagePt(e)); };

  // ---------- drawing it ----------
  const live = store.tool === "select" && !store.busy;
  const marked = new Set(ov.marked || []);
  const render = (s: Shape) => {
    const editing = store.editing === s.id;
    switch (s.type) {
      case "geo": return <GeoView key={s.id} s={s} dark={dark} editing={editing} store={store} />;
      case "draw": return <DrawView key={s.id} s={s} dark={dark} />;
      case "arrow": return <ArrowView key={s.id} s={s} dark={dark} editing={editing} store={store} />;
      case "text": return <TextView key={s.id} s={s} dark={dark} editing={editing} store={store} />;
      case "note": return <NoteView key={s.id} s={s} dark={dark} editing={editing} store={store} />;
      case "image": return <ImageView key={s.id} s={s} />;
      case "video": return <VideoView key={s.id} s={s} store={store} zoom={z} hovered={store.hovered === s.id} selected={store.selected.includes(s.id)} busy={!!store.busy} />;
      case "widget": return <WidgetView key={s.id} s={s} store={store} live={live} selected={store.selected.includes(s.id)} skin={skin} missing={catalog.loaded && !catalog.get(s.widget)} onGrab={(e) => grabWidget(e, s.id)} />;
    }
  };
  const grabWidget = (e: React.PointerEvent, id: string) => {
    e.preventDefault(); e.stopPropagation(); setMenu(null);
    (document.activeElement as HTMLElement | null)?.blur?.();
    view.current!.setPointerCapture(e.pointerId);
    if (!store.selected.includes(id)) store.select([id]);
    store.begin(); drag.current = translating(store.selected, toPagePt(e)); store.busy = "translating";
  };

  const g = 32 * z;
  const outline = (s: Shape, stroke: string, width: number, key: string) => {
    if (s.type === "arrow") return <path key={key} d={arrowGeo(s, store.get).path} fill="none" stroke={stroke} strokeWidth={width} />;
    const tf = `translate(${s.x} ${s.y}) rotate(${(s.rot * 180) / Math.PI} ${s.w / 2} ${s.h / 2})`;
    if (s.type === "draw") return <path key={key} transform={tf} d={s.highlight || s.points.length < 2 ? strokePath(s) : "M" + drawCenterline(s).map((q) => `${q.x},${q.y}`).join("L")} fill="none" stroke={stroke} strokeWidth={width} strokeLinejoin="round" />;
    const pts = shapeOutline(s);
    const rr = s.type === "widget" || s.type === "video" ? 12 : 0;
    if (rr) return <rect key={key} transform={tf} width={s.w} height={s.h} rx={rr} fill="none" stroke={stroke} strokeWidth={width} />;
    return <path key={key} transform={tf} d={"M" + pts.map((q) => `${q.x},${q.y}`).join("L") + "Z"} fill="none" stroke={stroke} strokeWidth={width} />;
  };
  const hp = handlePts();
  const hoverShape = store.hovered && !store.selected.includes(store.hovered) && store.tool === "select" && !store.busy ? store.get(store.hovered) : null;
  const target = ov.target ? store.get(ov.target) : null;
  const styling = store.tool !== "select" && store.tool !== "hand" && store.tool !== "laser" && store.tool !== "eraser" ? true : sel.some((s) => s.type !== "image" && s.type !== "video" && s.type !== "widget") && !store.busy;

  return (
    <div className={"pb" + (dark ? " dark" : "") + (compact ? " compact" : "")}>
      <div ref={view} className="pb-view" onScroll={(e) => { e.currentTarget.scrollTop = 0; e.currentTarget.scrollLeft = 0; }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onPointerLeave={() => { if (store.hovered) { store.hovered = null; store.emit(); } }} onContextMenu={onContextMenu}
        onDragOver={(e) => { if ([...e.dataTransfer.items].some((i) => i.kind === "file")) e.preventDefault(); }} onDrop={onDrop}>
        <div className="pb-grid" style={{ backgroundImage: g < 7 ? "none" : undefined, backgroundSize: `${g}px ${g}px`, backgroundPosition: `${cam.x * z}px ${cam.y * z}px` }} />
        <div className="pb-world" style={{ transform: `scale(${z}) translate(${cam.x}px, ${cam.y}px)`, ["--z" as any]: z }}>
          {store.list().map(render)}
        </div>
        {marked.size > 0 && <style>{[...marked].map((id) => `.pb-shape[data-id="${id}"]{opacity:.25!important}`).join("")}</style>}
        {/* what's under the pointer, what's selected, and its handles */}
        <svg className="pb-overlay">
          <g transform={`scale(${z}) translate(${cam.x} ${cam.y})`}>
            {hoverShape && outline(hoverShape, SELECT, 1.5, "hover")}
            {sel.length > 1 && sel.map((s) => outline(s, SELECT, 1, "o" + s.id))}
            {single && single.type !== "widget" && !store.editing && outline(single, SELECT, 1.5, "one")}
            {target && outline(target, SELECT, 2.5, "target")}
          </g>
          {frame && !store.busy?.startsWith("draw") && (
            <g>
              <path d={"M" + frame.corners.map((q) => `${q.x},${q.y}`).join("L") + "Z"} fill="none" stroke={SELECT} strokeWidth={1.5} />
              {resizable && hp && (dist(frame.corners[0], frame.corners[2]) >= 36 ? HANDLES : (["nw", "ne", "se", "sw"] as Handle[])).filter((h) => h.length === 2 || dist(frame.corners[0], frame.corners[1]) > 60 || dist(frame.corners[1], frame.corners[2]) > 60).filter((h) => h.length === 2).map((h) => (
                <rect key={h} x={hp[h].x - 4.5} y={hp[h].y - 4.5} width={9} height={9} rx={2} fill="#fff" stroke={SELECT} strokeWidth={1.5} transform={frame.rot ? `rotate(${(frame.rot * 180) / Math.PI} ${hp[h].x} ${hp[h].y})` : undefined} />
              ))}
            </g>
          )}
          {single && single.type === "arrow" && !store.editing && (() => { const h = arrowHandles(single); return (["start", "end", "bend"] as const).map((w) => <circle key={w} cx={h[w].x} cy={h[w].y} r={w === "bend" ? 4.5 : 5.5} fill="#fff" stroke={SELECT} strokeWidth={1.5} />); })()}
          {ov.guides && (() => {
            // alignment lines in pink, gaps measured in canvas pixels (like Canva's smart guides)
            const G = "#ff3d8b", g = ov.guides;
            return <g className="pb-guides">
              {g.lines.map((l, i) => { const a = toScreen(pt(l.x1, l.y1)), b = toScreen(pt(l.x2, l.y2)); return <line key={"l" + i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={G} strokeWidth={1} strokeDasharray="4 3" />; })}
              {g.gaps.map((q, i) => {
                const a = toScreen(pt(q.x1, q.y1)), b = toScreen(pt(q.x2, q.y2)), v = a.x === b.x, m = pt((a.x + b.x) / 2, (a.y + b.y) / 2), t = String(Math.round(q.n)), w = t.length * 6.6 + 10;
                return <g key={"g" + i}>
                  <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={G} strokeWidth={1} />
                  {v ? <><line x1={a.x - 4} y1={a.y} x2={a.x + 4} y2={a.y} stroke={G} /><line x1={b.x - 4} y1={b.y} x2={b.x + 4} y2={b.y} stroke={G} /></> : <><line x1={a.x} y1={a.y - 4} x2={a.x} y2={a.y + 4} stroke={G} /><line x1={b.x} y1={b.y - 4} x2={b.x} y2={b.y + 4} stroke={G} /></>}
                  <rect x={m.x - w / 2} y={m.y - 9} width={w} height={18} rx={9} fill={G} />
                  <text x={m.x} y={m.y + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill="#fff" style={{ fontVariantNumeric: "tabular-nums" }}>{t}</text>
                </g>;
              })}
            </g>;
          })()}
          {ov.brush && (() => { const a = toScreen(pt(ov.brush.x, ov.brush.y)); return <rect x={a.x} y={a.y} width={ov.brush.w * z} height={ov.brush.h * z} fill="rgb(59 130 246 / .08)" stroke="rgb(59 130 246 / .6)" strokeWidth={1} />; })()}
          {ov.laser && ov.laser.length > 1 && (() => { const now = performance.now(); return ov.laser.slice(1).map((q, i) => { const a = toScreen(ov.laser![i].p), b = toScreen(q.p), age = (now - q.t) / 900; return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#ff3b30" strokeOpacity={Math.max(0, 1 - age)} strokeWidth={Math.max(1, 6 * (1 - age))} strokeLinecap="round" />; }); })()}
        </svg>
      </div>

      <Rail store={store} onImage={() => file.current?.click()} />
      {styling && <StylePanel store={store} />}
      {menu && <ContextMenu store={store} menu={menu} commands={commands} onClose={() => setMenu(null)} />}
      <input ref={file} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { const fs = [...(e.target.files || [])]; e.target.value = ""; if (!fs.length) return; const r = rect(); onFiles(fs, store.screenToPage(pt(r.left + r.width / 2, r.top + r.height / 2), r)); store.setTool("select"); }} />
    </div>
  );
}

const segD = (p: Pt, a: Pt, b: Pt) => { const d = sub(b, a), l2 = d.x * d.x + d.y * d.y, t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l2)) : 0; return dist(p, add(a, pt(d.x * t, d.y * t))); };
const normAngle = (a: number) => { const t = Math.PI * 2; return ((a % t) + t) % t; };
