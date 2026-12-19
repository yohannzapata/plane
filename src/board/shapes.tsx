import { memo, useEffect, useLayoutEffect, useRef } from "react";
import { arrowGeo, geoOutline, headPath, outlinePath, seedOf, strokePath } from "./geometry";
import { type ArrowShape, type DrawShape, FONT_FAMILY, FONT_SIZE, type GeoShape, type ImageShape, type NoteShape, NOTE, NOTE_FONT, paint, type Shape, STROKE, type TextShape } from "./model";
import { type Dir, nextNote } from "./notes";
import type { Store } from "./store";

/** Where a shape sits: its box, turned around its centre. */
export function Frame({ s, children, className = "", style }: { s: Shape; children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={"pb-shape " + className} data-id={s.id}
      style={{ transform: `translate(${s.x}px, ${s.y}px)${s.rot ? ` rotate(${s.rot}rad)` : ""}`, width: s.w, height: s.h, opacity: s.opacity, zIndex: 1, ...style }}>
      {children}
    </div>
  );
}

const dashArray = (dash: string, sw: number) => (dash === "dashed" ? `${sw * 2.4} ${sw * 2.4}` : dash === "dotted" ? `0 ${sw * 2.6}` : undefined);

/** The text inside a shape: shown as plain text, or edited in place. */
export function Label({ store, s, text, editing, color, font, size, align, valign = "middle", box, wrap = true, onSize, px, fit }: {
  store: Store; s: Shape; text: string; editing: boolean; color: string; font: keyof typeof FONT_FAMILY; size: keyof typeof FONT_SIZE; align: string; valign?: "start" | "middle"; box: "fill" | "auto"; wrap?: boolean; onSize?(w: number, h: number): void;
  /** font size in px instead of the size's usual one */ px?: number;
  /** shrink the text (down to half) when a long word wouldn't fit across, instead of breaking it */ fit?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const d = el.current; if (!editing || !d) return;
    d.textContent = text; d.focus({ preventScroll: true });
    const r = document.createRange(); r.selectNodeContents(d); const sel = getSelection(); sel?.removeAllRanges(); sel?.addRange(r); // select it all, like tldraw
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const fs = px ?? FONT_SIZE[size];
  useLayoutEffect(() => {
    const d = el.current; if (!d) return;
    if (fit) {
      d.style.fontSize = fs + "px"; d.style.overflowWrap = "normal";
      if (d.scrollWidth > d.clientWidth + 1) {
        d.style.fontSize = fs * Math.max(0.5, d.clientWidth / d.scrollWidth) + "px";
        if (d.scrollWidth > d.clientWidth + 1) d.style.overflowWrap = "anywhere"; // still too long: break it after all
      }
    }
    if (onSize) onSize(d.offsetWidth, d.offsetHeight);
  });
  // while typing in a note: Tab makes the next note to the right (Shift+Tab left), Ctrl+Enter one below (Ctrl+Shift+Enter above)
  const noteKey = (e: React.KeyboardEvent) => {
    if (s.type !== "note") return false;
    const mod = e.ctrlKey || e.metaKey, dir: Dir | null = e.key === "Tab" ? (e.shiftKey ? "left" : "right") : e.key === "Enter" && mod ? (e.shiftKey ? "up" : "down") : null;
    if (!dir) return false;
    e.preventDefault(); store.endEdit(); store.begin(); store.startEdit(nextNote(store, store.get(s.id) as NoteShape ?? s, dir)); return true;
  };
  const ta = align === "start" ? "left" : align === "end" ? "right" : "center";
  const common: React.CSSProperties = { fontFamily: FONT_FAMILY[font], fontSize: fit ? undefined : fs, lineHeight: 1.35, color, textAlign: ta as any, whiteSpace: wrap ? "pre-wrap" : "pre", overflowWrap: fit ? undefined : "break-word", minWidth: box === "auto" ? 8 : undefined, minHeight: fs * 1.35 };
  const content = editing
    ? <div ref={el} className="pb-text editing" contentEditable="plaintext-only" suppressContentEditableWarning spellCheck style={common}
        onInput={(e) => store.patch(s.id, { text: (e.currentTarget.textContent || "").replace(/\u200b/g, "") } as any)}
        onKeyDown={(e) => { e.stopPropagation(); if (noteKey(e)) return; if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); (e.currentTarget as HTMLElement).blur(); } }}
        onBlur={() => { if (store.editing === s.id) store.endEdit(); }} onPointerDown={(e) => e.stopPropagation()} />
    : <div ref={el} className="pb-text" style={common}>{text || (box === "auto" ? "\u200b" : "")}</div>;
  if (box === "auto") return content;
  return <div className="pb-label" style={{ justifyContent: valign === "start" ? "flex-start" : "center", alignItems: ta === "left" ? "flex-start" : ta === "right" ? "flex-end" : "center" }}>{content}</div>;
}

// ---------- geo ----------
export const GeoView = memo(function GeoView({ s, dark, editing, store }: { s: GeoShape; dark: boolean; editing: boolean; store: Store }) {
  const c = paint(s.color, dark), sw = STROKE[s.size], pts = geoOutline(s.geo, s.w, s.h);
  const d = outlinePath(pts, s.dash === "draw" ? sw * 0.9 : 0, seedOf(s.id));
  const fill = s.fill === "solid" ? c.solid : s.fill === "semi" ? c.semi : s.fill === "pattern" ? `url(#hatch-${s.id})` : "none";
  return (
    <Frame s={s}>
      <svg className="pb-svg" width={s.w} height={s.h}>
        {s.fill === "pattern" && <defs><pattern id={`hatch-${s.id}`} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="10" height="10" fill={c.semi} /><line x1="0" y1="0" x2="0" y2="10" stroke={c.solid} strokeWidth="3.5" /></pattern></defs>}
        <path d={d} fill={fill} stroke={c.stroke} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={dashArray(s.dash, sw)} />
        {s.geo === "x-box" && <path d={`M0,0L${s.w},${s.h}M${s.w},0L0,${s.h}`} stroke={c.stroke} strokeWidth={sw} strokeLinecap="round" strokeDasharray={dashArray(s.dash, sw)} />}
        {s.geo === "check-box" && <path d={`M${s.w * 0.25},${s.h * 0.52}L${s.w * 0.45},${s.h * 0.72}L${s.w * 0.76},${s.h * 0.3}`} fill="none" stroke={c.stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      {(s.text || editing) && <Label store={store} s={s} text={s.text} editing={editing} color={c.stroke} font={s.font} size={s.size} align={s.align} box="fill" />}
    </Frame>
  );
});

// ---------- freehand ----------
export const DrawView = memo(function DrawView({ s, dark }: { s: DrawShape; dark: boolean }) {
  const c = paint(s.color, dark), d = strokePath(s);
  const closedFill = s.closed && s.fill !== "none" ? (s.fill === "solid" ? c.solid : s.fill === "semi" ? c.semi : c.solid) : null;
  return (
    <Frame s={s} className={s.highlight ? "pb-highlight" : ""}>
      <svg className="pb-svg" width={Math.max(1, s.w)} height={Math.max(1, s.h)}>
        {closedFill && <path d={"M" + s.points.map(([x, y]) => `${x},${y}`).join("L") + "Z"} fill={closedFill} />}
        {s.dash === "solid" || s.dash === "draw" || s.highlight
          ? <path d={d} fill={s.highlight ? c.highlight : c.stroke} />
          : <path d={"M" + s.points.map(([x, y]) => `${x},${y}`).join("L")} fill="none" stroke={c.stroke} strokeWidth={STROKE[s.size] * 1.2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dashArray(s.dash, STROKE[s.size] * 1.2)} />}
      </svg>
    </Frame>
  );
});

// ---------- arrows and lines ----------
export function ArrowView({ s, dark, editing, store }: { s: ArrowShape; dark: boolean; editing: boolean; store: Store }) {
  const c = paint(s.color, dark), sw = STROKE[s.size], g = arrowGeo(s, store.get);
  const hs = headPath(s.headStart, g.a, s.bend ? g.c : g.b, sw), he = headPath(s.headEnd, g.b, s.bend ? g.c : g.a, sw);
  const label = s.text || editing;
  return (
    <div className="pb-shape pb-arrow" data-id={s.id} style={{ opacity: s.opacity }}>
      <svg className="pb-svg">
        <path d={g.path} fill="none" stroke={c.stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dashArray(s.dash, sw)} />
        {hs.d && <path d={hs.d} fill={hs.fill ? c.stroke : "none"} stroke={c.stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />}
        {he.d && <path d={he.d} fill={he.fill ? c.stroke : "none"} stroke={c.stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      {label && (
        <div className="pb-arrow-label" style={{ left: g.mid.x, top: g.mid.y }}>
          <Label store={store} s={s} text={s.text} editing={editing} color={c.stroke} font={s.font} size={s.size === "xl" ? "l" : s.size} align="middle" box="auto" />
        </div>
      )}
    </div>
  );
}

// ---------- text ----------
export const TextView = memo(function TextView({ s, dark, editing, store }: { s: TextShape; dark: boolean; editing: boolean; store: Store }) {
  const c = paint(s.color, dark);
  // the shape takes the size of its text (or keeps its width and wraps, once you've set one)
  const onSize = (w: number, h: number) => { const nw = s.auto ? Math.ceil(w) : s.w, nh = Math.ceil(h); if (Math.abs(nw - s.w) > 0.5 || Math.abs(nh - s.h) > 0.5) store.as("quiet", () => store.patch(s.id, { w: nw, h: nh })); };
  return (
    <Frame s={s} style={{ height: "auto", width: s.auto ? "max-content" : s.w }}>
      <Label store={store} s={s} text={s.text} editing={editing} color={c.stroke} font={s.font} size={s.size} align={s.align} box="auto" wrap={!s.auto} onSize={onSize} />
    </Frame>
  );
});

// ---------- sticky notes ----------
/** A square of coloured paper. It keeps its width, grows down as you write, and shrinks its text to fit a long word. */
export const NoteView = memo(function NoteView({ s, dark, editing, store }: { s: NoteShape; dark: boolean; editing: boolean; store: Store }) {
  const c = paint(s.color, dark);
  const onSize = (_w: number, h: number) => { const nh = Math.max(NOTE, Math.ceil(h + 32)); if (Math.abs(nh - s.h) > 0.5) store.as("quiet", () => store.patch(s.id, { h: nh })); };
  return (
    <Frame s={s} className={"pb-note" + (editing ? " editing" : "")} style={{ background: c.note }}>
      <div className="pb-note-body">
        <Label store={store} s={s} text={s.text} editing={editing} color={c.noteInk} font={s.font} size={s.size} px={NOTE_FONT[s.size]} align={s.align} box="auto" wrap fit onSize={onSize} />
      </div>
    </Frame>
  );
});

// ---------- pictures ----------
export const ImageView = memo(function ImageView({ s }: { s: ImageShape }) {
  return (
    <Frame s={s} className="pb-image">
      {s.src ? <img src={s.src} alt={s.name} draggable={false} /> : null}
      {s.uploading && <span className="pb-uploading" aria-label="Uploading" />}
    </Frame>
  );
});
