import { getStroke } from "perfect-freehand";
import { type ArrowShape, type DrawShape, type Geo, type Head, type Shape, NOTE, STROKE } from "./model";

export type Pt = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };
export const pt = (x: number, y: number): Pt => ({ x, y });
export const add = (a: Pt, b: Pt) => pt(a.x + b.x, a.y + b.y);
export const sub = (a: Pt, b: Pt) => pt(a.x - b.x, a.y - b.y);
export const mul = (a: Pt, k: number) => pt(a.x * k, a.y * k);
export const len = (a: Pt) => Math.hypot(a.x, a.y);
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const rotate = (p: Pt, r: number, c: Pt = pt(0, 0)) => { const s = Math.sin(r), k = Math.cos(r), d = sub(p, c); return pt(c.x + d.x * k - d.y * s, c.y + d.x * s + d.y * k); };
export const lerp = (a: Pt, b: Pt, t: number) => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);

// ---------- boxes ----------
export const boxOf = (pts: Pt[]): Box => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y; }
  return pts.length ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
};
export const unionBox = (bs: Box[]) => boxOf(bs.flatMap((b) => [pt(b.x, b.y), pt(b.x + b.w, b.y + b.h)]));
export const contains = (b: Box, p: Pt) => p.x >= b.x && p.y >= b.y && p.x <= b.x + b.w && p.y <= b.y + b.h;
export const overlaps = (a: Box, b: Box) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
export const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
export const center = (s: { x: number; y: number; w: number; h: number }) => pt(s.x + s.w / 2, s.y + s.h / 2);

/** A shape-local point (0..w, 0..h) to the page, and back. */
export const toPage = (s: Shape, p: Pt) => rotate(pt(s.x + p.x, s.y + p.y), s.rot, center(s));
export const toLocal = (s: Shape, p: Pt) => { const q = rotate(p, -s.rot, center(s)); return pt(q.x - s.x, q.y - s.y); };

// ---------- geo outlines (local coordinates) ----------
const poly = (w: number, h: number, n: number, start = -Math.PI / 2) => Array.from({ length: n }, (_, i) => { const a = start + (i * 2 * Math.PI) / n; return pt(w / 2 + (Math.cos(a) * w) / 2, h / 2 + (Math.sin(a) * h) / 2); });
const ellipse = (w: number, h: number, n = 64) => poly(w, h, n, 0);
export function geoOutline(g: Geo, w: number, h: number): Pt[] {
  switch (g) {
    case "ellipse": return ellipse(w, h);
    case "triangle": return [pt(w / 2, 0), pt(w, h), pt(0, h)];
    case "diamond": return [pt(w / 2, 0), pt(w, h / 2), pt(w / 2, h), pt(0, h / 2)];
    case "pentagon": return poly(w, h, 5);
    case "hexagon": return [pt(w * 0.25, 0), pt(w * 0.75, 0), pt(w, h / 2), pt(w * 0.75, h), pt(w * 0.25, h), pt(0, h / 2)];
    case "octagon": { const a = 0.29; return [pt(w * a, 0), pt(w * (1 - a), 0), pt(w, h * a), pt(w, h * (1 - a)), pt(w * (1 - a), h), pt(w * a, h), pt(0, h * (1 - a)), pt(0, h * a)]; }
    case "star": return Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.42 : 1; return pt(w / 2 + (Math.cos(a) * w * r) / 2, h / 2 + (Math.sin(a) * h * r) / 2 + h * 0.05); });
    case "rhombus": { const o = Math.min(w * 0.3, h * 0.6); return [pt(o, 0), pt(w, 0), pt(w - o, h), pt(0, h)]; }
    case "trapezoid": { const o = Math.min(w * 0.25, h * 0.6); return [pt(o, 0), pt(w - o, 0), pt(w, h), pt(0, h)]; }
    case "oval": { const r = Math.min(w, h) / 2, out: Pt[] = []; const cs = w >= h ? [pt(w - r, r), pt(r, r)] : [pt(r, h - r), pt(r, r)]; const base = w >= h ? -Math.PI / 2 : 0;
      cs.forEach((c, k) => { for (let i = 0; i <= 16; i++) { const a = base + k * Math.PI + (i * Math.PI) / 16; out.push(pt(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r)); } }); return out; }
    case "heart": return Array.from({ length: 48 }, (_, i) => { const t = (i / 48) * 2 * Math.PI, x = 16 * Math.sin(t) ** 3, y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t); return pt(w / 2 + (x / 34) * w, h * 0.42 - (y / 30) * h); });
    case "cloud": { const out: Pt[] = [], n = 9; for (let i = 0; i < n; i++) { const a0 = (i / n) * 2 * Math.PI, a1 = ((i + 1) / n) * 2 * Math.PI; for (let j = 0; j <= 6; j++) { const a = a0 + ((a1 - a0) * j) / 6, bump = Math.sin((j / 6) * Math.PI) * 0.12; out.push(pt(w / 2 + Math.cos(a) * w * (0.4 + bump), h / 2 + Math.sin(a) * h * (0.36 + bump))); } } return out; }
    case "arrow-right": { const t = Math.min(w * 0.45, h); return [pt(0, h * 0.25), pt(w - t, h * 0.25), pt(w - t, 0), pt(w, h / 2), pt(w - t, h), pt(w - t, h * 0.75), pt(0, h * 0.75)]; }
    case "arrow-left": return geoOutline("arrow-right", w, h).map((p) => pt(w - p.x, p.y));
    case "arrow-down": { const t = Math.min(h * 0.45, w); return [pt(w * 0.25, 0), pt(w * 0.75, 0), pt(w * 0.75, h - t), pt(w, h - t), pt(w / 2, h), pt(0, h - t), pt(w * 0.25, h - t)]; }
    case "arrow-up": return geoOutline("arrow-down", w, h).map((p) => pt(p.x, h - p.y));
    default: return [pt(0, 0), pt(w, 0), pt(w, h), pt(0, h)]; // rectangle, x-box, check-box
  }
}
/** The outline as an SVG path; "draw" dash makes it a little hand-made (stable per shape). */
export function outlinePath(pts: Pt[], wobble = 0, seed = 1, closed = true) {
  if (!pts.length) return "";
  let p = pts;
  if (wobble) {
    let r = seed; const rand = () => ((r = (r * 16807) % 2147483647) / 2147483647) - 0.5;
    p = densify(pts, closed, 26).map((q) => pt(q.x + rand() * wobble, q.y + rand() * wobble));
    return "M" + p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join("L") + (closed ? "Z" : "");
  }
  return "M" + p.map((q) => `${q.x.toFixed(2)},${q.y.toFixed(2)}`).join("L") + (closed ? "Z" : "");
}
function densify(pts: Pt[], closed: boolean, step: number) {
  const out: Pt[] = [], n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % pts.length], k = Math.max(1, Math.round(dist(a, b) / step)); for (let j = 0; j < k; j++) out.push(lerp(a, b, j / k)); }
  if (!closed) out.push(pts[pts.length - 1]);
  return out;
}
export const seedOf = (id: string) => [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7) || 7;

// ---------- freehand strokes ----------
export function strokePath(s: DrawShape) {
  const size = s.highlight ? STROKE[s.size] * 4.5 : STROKE[s.size] * 1.5 + 1;
  const outline = getStroke(s.points.map(([x, y, p]) => [x, y, s.pen ? p : 0.5]), { size, thinning: s.highlight ? 0 : s.pen ? 0.65 : 0.5, smoothing: 0.62, streamline: 0.5, simulatePressure: !s.pen && !s.highlight, last: true });
  if (!outline.length) return "";
  const d = outline.reduce((acc: (string | number)[], [x0, y0], i, arr) => { const [x1, y1] = arr[(i + 1) % arr.length]; acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2); return acc; }, ["M", ...outline[0], "Q"]);
  return d.map((v) => (typeof v === "number" ? v.toFixed(2) : v)).join(" ") + " Z";
}
export const drawCenterline = (s: DrawShape) => s.points.map(([x, y]) => pt(x, y));

// ---------- arrows ----------
export interface ArrowGeo { a: Pt; b: Pt; c: Pt; mid: Pt; path: string; samples: Pt[] }
type Lookup = (id: string) => Shape | undefined;
/** Where an arrow really runs: ends stuck to shapes follow them and stop at their edge. */
export function arrowGeo(s: ArrowShape, get: Lookup): ArrowGeo {
  const end = (t: ArrowShape["start"]) => { const target = t.bind && get(t.bind.id); return target ? { p: toPage(target, pt(t.bind!.nx * target.w, t.bind!.ny * target.h)), target } : { p: pt(t.x, t.y), target: undefined }; };
  const A = end(s.start), B = end(s.end);
  let a = A.p, b = B.p;
  const gap = STROKE[s.size] + 4;
  if (B.target && B.target.id !== A.target?.id) b = clipTo(B.target, a, b, gap);
  if (A.target && A.target.id !== B.target?.id) a = clipTo(A.target, b, a, gap);
  const m = lerp(a, b, 0.5), d = sub(b, a), l = len(d) || 1, n = pt(-d.y / l, d.x / l);
  const c = add(m, mul(n, 2 * s.bend)), mid = add(m, mul(n, s.bend));
  const samples = Array.from({ length: 25 }, (_, i) => { const t = i / 24, u = 1 - t; return pt(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y); });
  return { a, b, c, mid, samples, path: s.bend ? `M${a.x},${a.y} Q${c.x},${c.y} ${b.x},${b.y}` : `M${a.x},${a.y} L${b.x},${b.y}` };
}
/** Stop a line from `from` toward `to` where it first meets the target's outline, `gap` short of it. */
function clipTo(target: Shape, from: Pt, to: Pt, gap: number): Pt {
  const outline = shapeOutline(target).map((p) => toPage(target, p));
  let best: Pt | null = null, bestT = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i], q = outline[(i + 1) % outline.length], hit = segHit(from, to, p, q);
    if (hit && hit.t < bestT) { bestT = hit.t; best = hit.p; }
  }
  if (!best) return to;
  const d = sub(to, from), l = len(d) || 1;
  return dist(from, best) > gap ? sub(best, mul(d, gap / l)) : best;
}
function segHit(a: Pt, b: Pt, c: Pt, d: Pt) {
  const r = sub(b, a), s = sub(d, c), den = r.x * s.y - r.y * s.x; if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den, u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, p: add(a, mul(r, t)) } : null;
}
/** An arrowhead at `tip`, coming from `from`. */
export function headPath(kind: Head, tip: Pt, from: Pt, sw: number) {
  if (kind === "none") return { d: "", fill: false };
  const d = sub(tip, from), l = len(d) || 1, u = mul(d, 1 / l), n = pt(-u.y, u.x), k = Math.max(10, sw * 3.2 + 6);
  const back = sub(tip, mul(u, k)), L = add(back, mul(n, k * 0.55)), R = sub(back, mul(n, k * 0.55));
  const f = (p: Pt) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
  switch (kind) {
    case "arrow": return { d: `M${f(L)}L${f(tip)}L${f(R)}`, fill: false };
    case "triangle": return { d: `M${f(L)}L${f(tip)}L${f(R)}Z`, fill: true };
    case "diamond": { const mid = sub(tip, mul(u, k * 0.7)), far = sub(tip, mul(u, k * 1.4)); return { d: `M${f(tip)}L${f(add(mid, mul(n, k * 0.45)))}L${f(far)}L${f(sub(mid, mul(n, k * 0.45)))}Z`, fill: true }; }
    case "dot": { const r = k * 0.32, c = sub(tip, mul(u, r)); return { d: `M${c.x - r},${c.y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`, fill: true }; }
    case "bar": return { d: `M${f(add(tip, mul(n, k * 0.55)))}L${f(sub(tip, mul(n, k * 0.55)))}`, fill: false };
  }
}

// ---------- outlines, bounds, hits for every shape ----------
/** The shape's outline in its own coordinates (for hover, hit tests, and where arrows stop). */
export function shapeOutline(s: Shape): Pt[] {
  if (s.type === "geo") return geoOutline(s.geo, s.w, s.h);
  if (s.type === "note") return [pt(0, 0), pt(s.w, 0), pt(s.w, s.h), pt(0, s.h)];
  return [pt(0, 0), pt(s.w, 0), pt(s.w, s.h), pt(0, s.h)];
}
/** Axis-aligned page bounds. */
export function pageBox(s: Shape, get: Lookup): Box {
  if (s.type === "arrow") { const g = arrowGeo(s, get); return boxOf(g.samples); }
  if (s.rot === 0) return { x: s.x, y: s.y, w: s.w, h: s.h };
  return boxOf([pt(0, 0), pt(s.w, 0), pt(s.w, s.h), pt(0, s.h)].map((p) => toPage(s, p)));
}
const segDist = (p: Pt, a: Pt, b: Pt) => { const d = sub(b, a), l2 = d.x * d.x + d.y * d.y; const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l2)) : 0; return dist(p, add(a, mul(d, t))); };
export const polyDist = (p: Pt, pts: Pt[], closed: boolean) => { let m = Infinity; const n = closed ? pts.length : pts.length - 1; for (let i = 0; i < n; i++) m = Math.min(m, segDist(p, pts[i], pts[(i + 1) % pts.length])); return pts.length === 1 ? dist(p, pts[0]) : m; };
export const inPoly = (p: Pt, pts: Pt[]) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };

/** Does a page point touch the shape? `tol` is in page pixels. Hollow shapes are hit on their edge or their label. */
export function hits(s: Shape, p: Pt, tol: number, get: Lookup): boolean {
  if (s.type === "arrow") { const g = arrowGeo(s, get); return polyDist(p, g.samples, false) <= tol + STROKE[s.size] / 2 || (!!s.text && dist(p, g.mid) < 24); }
  const l = toLocal(s, p);
  if (s.type === "draw") { const pts = drawCenterline(s); if (s.closed && s.fill !== "none" && inPoly(l, pts)) return true; return polyDist(l, pts, s.closed) <= tol + (s.highlight ? STROKE[s.size] * 2.3 : STROKE[s.size]); }
  if (s.type === "geo") {
    const pts = geoOutline(s.geo, s.w, s.h);
    if (s.fill !== "none" || s.text) { if (inPoly(l, pts)) return true; }
    return polyDist(l, pts, true) <= tol + STROKE[s.size] / 2;
  }
  return l.x >= -tol && l.y >= -tol && l.x <= s.w + tol && l.y <= s.h + tol;
}
/** For box selection: is the shape inside the box, or does the box cut through it? */
export function brushHits(s: Shape, b: Box, get: Lookup): boolean {
  const pb = pageBox(s, get); if (!overlaps(pb, b)) return false; if (inside(pb, b)) return true;
  let pts: Pt[], closed = true;
  if (s.type === "arrow") { pts = arrowGeo(s, get).samples; closed = false; }
  else if (s.type === "draw") { pts = drawCenterline(s).map((q) => toPage(s, q)); closed = s.closed; }
  else pts = shapeOutline(s).map((q) => toPage(s, q));
  const edges = [pt(b.x, b.y), pt(b.x + b.w, b.y), pt(b.x + b.w, b.y + b.h), pt(b.x, b.y + b.h)];
  if (pts.some((q) => contains(b, q))) return true;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) if (segHit(pts[i], pts[(i + 1) % pts.length], edges[j], edges[(j + 1) % 4])) return true;
  return (s.type !== "draw" && s.type !== "arrow") && inPoly(pt(b.x, b.y), pts) && (s.type !== "geo" || s.fill !== "none");
}
export const noteHeight = (textH: number) => Math.max(NOTE, Math.ceil(textH + 32));
