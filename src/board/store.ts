import { type Pt, pageBox, unionBox, type Box } from "./geometry";
import { DEFAULT_STYLE, type Shape, type Style } from "./model";

export type Tool = "select" | "hand" | "draw" | "highlight" | "laser" | "eraser" | "arrow" | "line" | "text" | "note" | "geo";
export interface Camera { x: number; y: number; z: number } // screen = (page + cam) * z
type Entry = { before: Map<string, Shape | null>; after: Map<string, Shape | null> };
/** user: yours, undoable. history: undo/redo replaying. quiet: bookkeeping (saved, not undoable). remote: from the server (neither). */
export type Source = "user" | "history" | "quiet" | "remote";

/**
 * The canvas document: shapes, plus what you see (camera), what you picked (selection), the tool and the style for new shapes.
 * Shapes are immutable objects: every change replaces the object, so views can skip what didn't change.
 * Changes made between begin() and commit() undo as one step.
 */
export class Store {
  shapes = new Map<string, Shape>();
  camera: Camera = { x: 0, y: 0, z: 1 };
  selected: string[] = [];
  hovered: string | null = null;
  editing: string | null = null;
  tool: Tool = "select";
  toolLock = false;
  style: Style = { ...DEFAULT_STYLE };
  dark = false;
  /** set while something is being moved, sized, turned or brushed: widgets stop taking the pointer */
  busy: "" | "translating" | "resizing" | "rotating" | "brushing" | "drawing" | "panning" = "";
  version = 0;
  private listeners = new Set<() => void>();
  private docListeners = new Set<(mine: string[], all: string[]) => void>();
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private batch: Entry | null = null;
  private source: Source = "user";
  private sorted: Shape[] | null = null;

  // ---------- reading ----------
  get = (id: string) => this.shapes.get(id);
  /** All shapes, back to front. */
  list(): Shape[] { return (this.sorted ??= [...this.shapes.values()].sort((a, b) => a.z - b.z)); }
  selection(): Shape[] { return this.selected.map((id) => this.shapes.get(id)).filter(Boolean) as Shape[]; }
  boxOf(ids: string[]): Box | null { const ss = ids.map((id) => this.shapes.get(id)).filter(Boolean) as Shape[]; return ss.length ? unionBox(ss.map((s) => pageBox(s, this.get))) : null; }
  topZ() { let z = 0; for (const s of this.shapes.values()) if (s.z > z) z = s.z; return z; }
  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }

  // ---------- subscribing ----------
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  /** Document changes only (not camera or selection): for saving. */
  onDoc(fn: (mine: string[], all: string[]) => void) { this.docListeners.add(fn); return () => { this.docListeners.delete(fn); }; }
  private emitTimer = 0;
  emit() { this.version++; if (this.emitTimer) return; this.emitTimer = requestAnimationFrame(() => { this.emitTimer = 0; this.listeners.forEach((f) => f()); }); }
  /** Re-render now (used when the next frame is too late, e.g. right before measuring). */
  flushEmit() { if (this.emitTimer) { cancelAnimationFrame(this.emitTimer); this.emitTimer = 0; } this.version++; this.listeners.forEach((f) => f()); }

  // ---------- writing ----------
  private touch(id: string, next: Shape | null) {
    const prev = this.shapes.get(id) ?? null;
    if (this.source === "user") {
      const e = this.batch ?? { before: new Map(), after: new Map() };
      if (!e.before.has(id)) e.before.set(id, prev);
      e.after.set(id, next);
      if (!this.batch) this.pushEntry(e);
    }
    if (next) this.shapes.set(id, next); else this.shapes.delete(id);
    this.sorted = null;
    this.mark(id);
  }
  /** what changed since the last save signal: everything that isn't from the server, and which of it was yours */
  private changedAll = new Set<string>();
  private changedMine = new Set<string>();
  private docTimer = 0;
  private mark(id: string) {
    if (this.source === "remote") return this.emit();
    this.changedAll.add(id); if (this.source !== "quiet") this.changedMine.add(id);
    if (!this.docTimer) this.docTimer = window.setTimeout(() => { this.docTimer = 0; const mine = [...this.changedMine], all = [...this.changedAll]; this.changedMine.clear(); this.changedAll.clear(); this.docListeners.forEach((f) => f(mine, all)); });
    this.emit();
  }
  put(...shapes: Shape[]) { for (const s of shapes) this.touch(s.id, s); this.emit(); }
  patch<T extends Shape>(id: string, p: Partial<T>) { const s = this.shapes.get(id); if (s) this.put({ ...s, ...p } as Shape); }
  remove(...ids: string[]) {
    // arrows stuck to a removed shape keep their place but let go
    const gone = new Set(ids);
    for (const s of this.shapes.values()) if (s.type === "arrow" && !gone.has(s.id)) {
      const fix = (t: typeof s.start) => (t.bind && gone.has(t.bind.id) ? { x: t.x, y: t.y } : t);
      if ((s.start.bind && gone.has(s.start.bind.id)) || (s.end.bind && gone.has(s.end.bind.id))) this.touch(s.id, { ...s, start: fix(s.start), end: fix(s.end) });
    }
    for (const id of ids) if (this.shapes.has(id)) this.touch(id, null);
    this.selected = this.selected.filter((id) => !gone.has(id));
    if (this.editing && gone.has(this.editing)) this.editing = null;
    this.emit();
  }
  /** Changes inside run as one undo step. */
  begin() { if (!this.batch) this.batch = { before: new Map(), after: new Map() }; }
  commit() { const e = this.batch; this.batch = null; if (e && e.after.size) this.pushEntry(e); }
  cancel() { const e = this.batch; this.batch = null; if (e) this.apply(e.before); }
  transact<T>(fn: () => T): T { const outer = !!this.batch; if (!outer) this.begin(); try { return fn(); } finally { if (!outer) this.commit(); } }
  /** Changes that aren't yours to undo: from the server, or bookkeeping like a video's position. */
  as<T>(source: Source, fn: () => T): T { const prev = this.source; this.source = source; try { return fn(); } finally { this.source = prev; } }
  private pushEntry(e: Entry) {
    // drop no-op entries (e.g. a click that didn't move anything)
    for (const [id, a] of e.after) if (a === e.before.get(id) || JSON.stringify(a) === JSON.stringify(e.before.get(id))) { e.after.delete(id); e.before.delete(id); }
    if (!e.after.size) return;
    this.undoStack.push(e); if (this.undoStack.length > 300) this.undoStack.shift(); this.redoStack = [];
  }
  private apply(m: Map<string, Shape | null>) { this.as("history", () => { for (const [id, s] of m) { if (s) this.shapes.set(id, s); else this.shapes.delete(id); this.mark(id); } }); this.sorted = null; }
  undo() { this.commit(); const e = this.undoStack.pop(); if (!e) return; this.apply(e.before); this.redoStack.push(e); this.selected = [...e.before.keys()].filter((id) => this.shapes.has(id)); this.editing = null; this.emit(); }
  redo() { const e = this.redoStack.pop(); if (!e) return; this.apply(e.after); this.undoStack.push(e); this.selected = [...e.after.keys()].filter((id) => this.shapes.has(id)); this.emit(); }

  // ---------- editing text ----------
  /** Start typing into a shape; everything until endEdit() undoes as one step (with the shape's creation, if it was just made). */
  startEdit(id: string) { const sh = this.shapes.get(id); if (!sh || sh.locked) return; if (!this.batch) this.begin(); this.editing = id; this.selected = [id]; this.tool = "select"; this.emit(); }
  endEdit() {
    const id = this.editing; if (!id) return;
    this.editing = null;
    const sh = this.shapes.get(id);
    if (sh && sh.type === "text" && !sh.text.trim()) this.remove(id); // an empty text box goes away
    this.commit(); this.emit();
  }

  // ---------- view state (never in undo) ----------
  select(ids: string[]) { const next = ids.filter((id) => this.shapes.has(id)); if (next.join() === this.selected.join()) return; this.selected = next; if (this.editing && !next.includes(this.editing)) this.editing = null; this.emit(); }
  setTool(t: Tool) { this.tool = t; this.editing = null; if (t !== "select") this.selected = []; this.emit(); }
  setCamera(c: Camera) { this.camera = { x: c.x, y: c.y, z: Math.min(8, Math.max(0.08, c.z)) }; this.emit(); this.cameraListeners.forEach((f) => f()); }
  private cameraListeners = new Set<() => void>();
  onCamera(fn: () => void) { this.cameraListeners.add(fn); return () => { this.cameraListeners.delete(fn); }; }
  screenToPage(p: Pt, rect: DOMRect): Pt { const c = this.camera; return { x: (p.x - rect.left) / c.z - c.x, y: (p.y - rect.top) / c.z - c.y }; }
  /** Zoom about a screen point (relative to the canvas), keeping what's under it in place. */
  zoomAt(sx: number, sy: number, z: number) { const c = this.camera, nz = Math.min(8, Math.max(0.08, z)); const px = sx / c.z - c.x, py = sy / c.z - c.y; this.setCamera({ x: sx / nz - px, y: sy / nz - py, z: nz }); }

  /** Smoothly bring a page box into view. */
  private anim = 0;
  zoomTo(b: Box, view: { w: number; h: number }, opts: { maxZ?: number; pad?: number; animate?: boolean } = {}) {
    const pad = opts.pad ?? 80, z = Math.min(opts.maxZ ?? 1, Math.max(0.08, Math.min((view.w - pad * 2) / Math.max(b.w, 1), (view.h - pad * 2) / Math.max(b.h, 1))));
    const target = { x: view.w / 2 / z - (b.x + b.w / 2), y: view.h / 2 / z - (b.y + b.h / 2), z };
    this.animateTo(target, opts.animate === false ? 0 : 320);
  }
  animateTo(target: Camera, ms = 320) {
    cancelAnimationFrame(this.anim);
    if (!ms || matchMedia("(prefers-reduced-motion: reduce)").matches) return this.setCamera(target);
    const from = { ...this.camera }, t0 = performance.now(), ease = (t: number) => 1 - Math.pow(1 - t, 3);
    // interpolate in screen space so the motion looks straight
    const step = () => {
      const t = Math.min(1, (performance.now() - t0) / ms), k = ease(t), z = from.z + (target.z - from.z) * k;
      const sx = from.x * from.z + (target.x * target.z - from.x * from.z) * k, sy = from.y * from.z + (target.y * target.z - from.y * from.z) * k;
      this.setCamera({ x: sx / z, y: sy / z, z }); if (t < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  // ---------- saving ----------
  /** The document as plain data (widgets excluded: they live in board.json). */
  serialize() { return { format: "plane-canvas", version: 1, shapes: this.list().filter((s) => s.type !== "widget") }; }
  load(shapes: Shape[]) { this.as("quiet", () => { for (const s of shapes) this.shapes.set(s.id, s); }); this.sorted = null; this.undoStack = []; this.redoStack = []; this.emit(); }
}
