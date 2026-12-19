import type { Box } from "./geometry";

/**
 * Smart guides, the way design tools do them: while you move or size something, its edges and centre snap to the
 * edges and centres of the things around it, and to equal spacing between two neighbours. What lines up is drawn as a
 * line; the gaps are measured and labelled in canvas pixels. Everything here is in page coordinates.
 */
export interface Seg { x1: number; y1: number; x2: number; y2: number }
export interface Gap extends Seg { n: number }
export interface Guides { lines: Seg[]; gaps: Gap[] }
type Eq = { axis: "x" | "y"; a: Box; b: Box } | null;

const xs = (b: Box) => [b.x, b.x + b.w / 2, b.x + b.w];
const ys = (b: Box) => [b.y, b.y + b.h / 2, b.y + b.h];
const overlapY = (a: Box, b: Box) => a.y < b.y + b.h && b.y < a.y + a.h;
const overlapX = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w;

/** the nearest neighbours on each side of a box, in its row (x) or column (y) */
function neighbours(b: Box, cands: Box[], axis: "x" | "y") {
  let before: Box | null = null, after: Box | null = null;
  for (const c of cands) {
    if (axis === "x") {
      if (!overlapY(b, c)) continue;
      if (c.x + c.w <= b.x + b.w / 2 && (!before || c.x + c.w > before.x + before.w)) before = c;
      if (c.x >= b.x + b.w / 2 && (!after || c.x < after.x)) after = c;
    } else {
      if (!overlapX(b, c)) continue;
      if (c.y + c.h <= b.y + b.h / 2 && (!before || c.y + c.h > before.y + before.h)) before = c;
      if (c.y >= b.y + b.h / 2 && (!after || c.y < after.y)) after = c;
    }
  }
  return { before, after };
}

/** How far to nudge a moving box so it lines up (or sits evenly between two neighbours), on each axis. */
export function snapMove(b: Box, cands: Box[], thr: number) {
  const axis = (k: "x" | "y") => {
    const mine = k === "x" ? xs(b) : ys(b);
    let best = Infinity, eq: Eq = null;
    for (const c of cands) for (const v of k === "x" ? xs(c) : ys(c)) for (const m of mine) { const d = v - m; if (Math.abs(d) < Math.abs(best) && Math.abs(d) <= thr) best = d; }
    // equal spacing between the nearest neighbour on each side
    const { before, after } = neighbours(b, cands, k);
    if (before && after) {
      const start = k === "x" ? before.x + before.w : before.y + before.h, end = k === "x" ? after.x : after.y, size = k === "x" ? b.w : b.h;
      if (end - start > size) {
        const d = (start + end - size) / 2 - (k === "x" ? b.x : b.y);
        if (Math.abs(d) <= thr && Math.abs(d) <= Math.abs(best) + 0.5) { best = d; eq = { axis: k, a: before, b: after }; }
      }
    }
    return { d: Number.isFinite(best) ? best : 0, eq };
  };
  const X = axis("x"), Y = axis("y");
  return { dx: X.d, dy: Y.d, eq: [X.eq, Y.eq].filter(Boolean) as NonNullable<Eq>[] };
}

/** Snap one value (an edge being dragged) to the nearest edge or centre around it. */
export function snapValue(v: number, cands: Box[], axis: "x" | "y", thr: number) {
  let best = 0, bd = thr + 1;
  for (const c of cands) for (const t of axis === "x" ? xs(c) : ys(c)) { const d = Math.abs(t - v); if (d < bd) { bd = d; best = t - v; } }
  return bd <= thr ? best : 0;
}

/** What to draw for a box in its final place: the lines it shares with others, and the gaps to the nearest of them. */
export function guidesFor(b: Box, cands: Box[], eq: NonNullable<Eq>[] = []): Guides {
  const lines: Seg[] = [], gaps: Gap[] = [], E = 0.5;
  const along = (k: "x" | "y") => {
    for (const v of k === "x" ? xs(b) : ys(b)) {
      const hits = cands.filter((c) => (k === "x" ? xs(c) : ys(c)).some((t) => Math.abs(t - v) < E));
      if (!hits.length) continue;
      if (k === "x") {
        const lo = Math.min(b.y, ...hits.map((c) => c.y)), hi = Math.max(b.y + b.h, ...hits.map((c) => c.y + c.h));
        lines.push({ x1: v, y1: lo, x2: v, y2: hi });
      } else {
        const lo = Math.min(b.x, ...hits.map((c) => c.x)), hi = Math.max(b.x + b.w, ...hits.map((c) => c.x + c.w));
        lines.push({ x1: lo, y1: v, x2: hi, y2: v });
      }
      // the gap to the nearest thing on this line
      let near: Gap | null = null;
      for (const c of hits) {
        let g: Gap | null = null;
        if (k === "x") {
          if (c.y + c.h <= b.y) g = { x1: v, y1: c.y + c.h, x2: v, y2: b.y, n: b.y - (c.y + c.h) };
          else if (c.y >= b.y + b.h) g = { x1: v, y1: b.y + b.h, x2: v, y2: c.y, n: c.y - (b.y + b.h) };
        } else {
          if (c.x + c.w <= b.x) g = { x1: c.x + c.w, y1: v, x2: b.x, y2: v, n: b.x - (c.x + c.w) };
          else if (c.x >= b.x + b.w) g = { x1: b.x + b.w, y1: v, x2: c.x, y2: v, n: c.x - (b.x + b.w) };
        }
        if (g && g.n >= 1 && (!near || g.n < near.n)) near = g;
      }
      if (near && !gaps.some((g) => Math.abs(g.n - near!.n) < E && (k === "x" ? g.y1 === near!.y1 : g.x1 === near!.x1))) gaps.push(near);
    }
  };
  along("x"); along("y");
  // equal spacing: both gaps, measured
  for (const q of eq) {
    if (q.axis === "x") {
      const y = (Math.max(b.y, q.a.y, q.b.y) + Math.min(b.y + b.h, q.a.y + q.a.h, q.b.y + q.b.h)) / 2;
      gaps.push({ x1: q.a.x + q.a.w, y1: y, x2: b.x, y2: y, n: b.x - (q.a.x + q.a.w) }, { x1: b.x + b.w, y1: y, x2: q.b.x, y2: y, n: q.b.x - (b.x + b.w) });
    } else {
      const x = (Math.max(b.x, q.a.x, q.b.x) + Math.min(b.x + b.w, q.a.x + q.a.w, q.b.x + q.b.w)) / 2;
      gaps.push({ x1: x, y1: q.a.y + q.a.h, x2: x, y2: b.y, n: b.y - (q.a.y + q.a.h) }, { x1: x, y1: b.y + b.h, x2: x, y2: q.b.y, n: q.b.y - (b.y + b.h) });
    }
  }
  return { lines, gaps };
}
