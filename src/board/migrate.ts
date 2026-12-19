import { rotate, pt } from "./geometry";
import { type Align, type Color, COLORS, type Dash, type Fill, type Font, GEOS, type Geo, type Head, type Shape, type Size, NOTE } from "./model";

/**
 * Canvases saved while Plane used tldraw are turned into Plane's own shapes once, when they are first opened.
 * Shapes, text, notes, arrows, pictures and videos come across; freehand strokes (stored compressed) do not.
 */
export function fromTldraw(snap: any): { shapes: Shape[]; skipped: number } {
  const records: any[] = Object.values(snap?.document?.store ?? snap?.store ?? {});
  const assets = new Map(records.filter((r) => r?.typeName === "asset").map((r) => [r.id, r]));
  const bindings = records.filter((r) => r?.typeName === "binding" && r.type === "arrow");
  const shapes = records.filter((r) => r?.typeName === "shape" && r.parentId?.startsWith("page:")).sort((a, b) => (a.index < b.index ? -1 : a.index > b.index ? 1 : 0));
  const out: Shape[] = []; let skipped = 0, z = 0;
  const id = (tid: string) => tid.replace(/^shape:/, "");
  const color = (c: string): Color => (COLORS.includes(c as Color) ? (c as Color) : c === "white" ? "grey" : "black");
  const fill = (f: string): Fill => (f === "fill" ? "solid" : f === "lined-fill" ? "pattern" : (["none", "semi", "solid", "pattern"].includes(f) ? f : "none") as Fill);
  const dash = (d: string): Dash => ((["draw", "solid", "dashed", "dotted"].includes(d) ? d : "solid") as Dash);
  const size = (s: string): Size => ((["s", "m", "l", "xl"].includes(s) ? s : "m") as Size);
  const font = (f: string): Font => ((["draw", "sans", "serif", "mono"].includes(f) ? f : "sans") as Font);
  const align = (a: string): Align => (a?.startsWith("start") ? "start" : a?.startsWith("end") ? "end" : "middle");
  const head = (h: string): Head => (h === "pipe" ? "bar" : h === "square" ? "diamond" : h === "inverted" ? "triangle" : ((["none", "arrow", "triangle", "dot", "bar", "diamond"].includes(h) ? h : "none") as Head));
  const text = (p: any): string => (typeof p.text === "string" ? p.text : plain(p.richText));
  // tldraw turns a shape about its top-left corner; Plane turns it about its centre
  const box = (r: any, w: number, h: number) => { const c = rotate(pt(r.x + w / 2, r.y + h / 2), r.rotation || 0, pt(r.x, r.y)); return { x: c.x - w / 2, y: c.y - h / 2, w, h, rot: r.rotation || 0 }; };

  for (const r of shapes) {
    const p = r.props || {}, base = { id: id(r.id), z: ++z, opacity: r.opacity ?? 1, locked: !!r.isLocked || undefined };
    switch (r.type) {
      case "geo": {
        const g: Geo = GEOS.includes(p.geo) ? p.geo : p.geo === "rhombus-2" ? "rhombus" : "rectangle";
        out.push({ ...base, ...box(r, p.w, p.h + (p.growY || 0)), type: "geo", geo: g, color: color(p.color), fill: fill(p.fill), dash: dash(p.dash), size: size(p.size), font: font(p.font), align: align(p.align), text: text(p) });
        break;
      }
      case "text": out.push({ ...base, ...box(r, p.w || 8, 32), type: "text", text: text(p), color: color(p.color), size: size(p.size), font: font(p.font), align: align(p.textAlign ?? p.align), auto: p.autoSize !== false }); break;
      case "note": out.push({ ...base, ...box(r, NOTE, NOTE + (p.growY || 0)), type: "note", text: text(p), color: color(p.color), size: size(p.size), font: font(p.font), align: align(p.align) }); break;
      case "image": case "video": {
        const a = assets.get(p.assetId), src = a?.props?.src;
        if (!src || src.startsWith("data:") && src.length > 4e6) { skipped++; break; }
        const b = box(r, p.w, p.h);
        out.push(r.type === "image" ? { ...base, ...b, type: "image", src, name: a.props.name || "" } : { ...base, ...b, type: "video", src, name: a.props.name || "", time: p.time || 0 });
        break;
      }
      case "arrow": case "line": {
        let pts: { x: number; y: number }[] = [];
        if (r.type === "arrow") pts = [p.start, p.end];
        else pts = Object.values(p.points || {}).sort((a: any, b: any) => (a.index < b.index ? -1 : 1)) as any;
        if (pts.length < 2 || !pts[0] || !pts[pts.length - 1]) { skipped++; break; }
        const abs = (q: any) => { const v = rotate(pt(r.x + q.x, r.y + q.y), r.rotation || 0, pt(r.x, r.y)); return { x: v.x, y: v.y }; };
        const a = abs(pts[0]), b = abs(pts[pts.length - 1]);
        // where the arrow was stuck to a shape, it stays stuck
        const bound = (term: "start" | "end") => { const bd = bindings.find((x) => x.fromId === r.id && x.props?.terminal === term); if (!bd) return undefined; const na = bd.props.normalizedAnchor || { x: 0.5, y: 0.5 }; return { id: id(bd.toId), nx: na.x, ny: na.y }; };
        out.push({ ...base, x: 0, y: 0, w: 0, h: 0, rot: 0, type: "arrow", start: { ...a, bind: bound("start") }, end: { ...b, bind: bound("end") }, bend: r.type === "arrow" ? -(p.bend || 0) : 0, color: color(p.color), dash: dash(p.dash), size: size(p.size), font: font(p.font), headStart: r.type === "arrow" ? head(p.arrowheadStart) : "none", headEnd: r.type === "arrow" ? head(p.arrowheadEnd) : "none", text: text(p), line: r.type === "line" });
        break;
      }
      case "draw": case "highlight": {
        const segs = p.segments || [], points: number[][] = [];
        for (const s of segs) if (Array.isArray(s.points)) for (const q of s.points) points.push([q.x, q.y, q.z ?? 0.5]);
        if (points.length < 2) { skipped++; break; }
        const xs = points.map((q) => q[0]), ys = points.map((q) => q[1]), mx = Math.min(...xs), my = Math.min(...ys), w = Math.max(1, Math.max(...xs) - mx), h = Math.max(1, Math.max(...ys) - my);
        out.push({ ...base, ...box({ ...r, x: r.x + mx, y: r.y + my }, w, h), type: "draw", points: points.map(([x, y, pr]) => [x - mx, y - my, pr]), color: color(p.color), fill: fill(p.fill), dash: dash(p.dash), size: size(p.size), pen: !!p.isPen, highlight: r.type === "highlight", closed: !!p.isClosed });
        break;
      }
      default: if (r.type !== "plane-widget") skipped++;
    }
  }
  // drop bindings that point at shapes that didn't come across
  const ids = new Set(out.map((s) => s.id));
  for (const s of out) if (s.type === "arrow") { if (s.start.bind && !ids.has(s.start.bind.id)) delete s.start.bind; if (s.end.bind && !ids.has(s.end.bind.id)) delete s.end.bind; if (!s.start.bind) delete s.start.bind; if (!s.end.bind) delete s.end.bind; }
  return { shapes: out, skipped };
}

/** tldraw's rich text (a ProseMirror document) as plain lines */
function plain(doc: any): string {
  if (!doc) return "";
  const block = (n: any): string => (n.type === "text" ? n.text || "" : n.type === "hardBreak" ? "\n" : (n.content || []).map(block).join(""));
  return (doc.content || []).map(block).join("\n").replace(/\s+$/, "");
}
