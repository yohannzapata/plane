import { useEffect, useRef, useState } from "react";
import { geoOutline } from "./geometry";
import { type Align, COLORS, type Dash, type Fill, type Font, GEOS, type Geo, type Head, hasText, paint, type Shape, type Size, type Style, isStyled } from "./model";
import type { Store, Tool } from "./store";

// ---------- icons (drawn for Plane) ----------
const P: Record<string, string> = {
  select: "M6 3.5 18.5 12l-5.6 1.2 3.2 6.1-2.3 1.2-3.2-6.2L6 18.6Z",
  hand: "M8 12V6.5a1.5 1.5 0 0 1 3 0V11M11 10.5V5a1.5 1.5 0 0 1 3 0v5.5M14 10.5V6.5a1.5 1.5 0 0 1 3 0V14c0 4-2.6 6.5-6 6.5-2.6 0-4-1.2-5.4-3.4L4 14.3a1.5 1.5 0 0 1 2.5-1.6L8 14.5",
  draw: "M4 20c3-1 5.5-3.5 8-7l5-7.5a2 2 0 0 1 3.2 2.4L15 15c-2.5 3.3-5.5 5-11 5Z",
  highlight: "M9 15 4.5 19.5H9l1.6-1.6M8.5 14.5l6.8-9.3a2.1 2.1 0 0 1 3.3 2.6l-7 9.1-3.1-2.4ZM14 20h6",
  laser: "M12 3v3M12 18v3M3 12h3M18 12h3M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18",
  eraser: "M8.5 19.5 4 15a2 2 0 0 1 0-2.8l8.2-8.2a2 2 0 0 1 2.8 0l4.4 4.4a2 2 0 0 1 0 2.8L12 18.6M8.5 19.5H20M8 9.5l6.5 6.5",
  arrow: "M5 19 19 5M10 5h9v9",
  line: "M5 19 19 5",
  text: "M5 6V4.5h14V6M12 4.5v15M9 19.5h6",
  note: "M5 4h14v11l-5 5H5ZM14 20v-5h5",
  image: "M4 5h16v14H4ZM8.5 9a1.5 1.5 0 1 0 0 .01M20 15l-4.5-4.5L7 19",
  more: "M9 6l6 6-6 6",
  lock: "M6 11h12v9H6ZM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
};
export function Ico({ name, size = 18 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={P[name] || ""} /></svg>;
}
/** a geo shape's own outline as its icon */
function GeoIcon({ geo, size = 18 }: { geo: Geo; size?: number }) {
  const pts = geoOutline(geo, 16, 16).map((p) => `${(p.x + 4).toFixed(1)},${(p.y + 4).toFixed(1)}`).join("L");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      <path d={"M" + pts + "Z"} />
      {geo === "x-box" && <path d="M4 4l16 16M20 4 4 20" />}
      {geo === "check-box" && <path d="M8 12.3l3 3 5-6" />}
    </svg>
  );
}
const label = (s: string) => s.replace(/-/g, " ");

// ---------- the tool rail ----------
type Item = { tool: Tool; geo?: Geo; icon: React.ReactNode; title: string; key?: string };
const MAIN: Item[] = [
  { tool: "select", icon: <Ico name="select" />, title: "Select", key: "V" },
  { tool: "hand", icon: <Ico name="hand" />, title: "Hand", key: "H" },
  { tool: "draw", icon: <Ico name="draw" />, title: "Draw", key: "D" },
  { tool: "eraser", icon: <Ico name="eraser" />, title: "Eraser", key: "E" },
  { tool: "arrow", icon: <Ico name="arrow" />, title: "Arrow", key: "A" },
  { tool: "text", icon: <Ico name="text" />, title: "Text", key: "T" },
  { tool: "note", icon: <Ico name="note" />, title: "Note", key: "N" },
];
const SHAPES: Geo[] = ["rectangle", "ellipse", "triangle", "diamond", "hexagon"];
const MORE: Item[] = [
  ...GEOS.filter((g) => !SHAPES.includes(g)).map((g) => ({ tool: "geo" as Tool, geo: g, icon: <GeoIcon geo={g} />, title: label(g) })),
  { tool: "line", icon: <Ico name="line" />, title: "Line", key: "L" },
  { tool: "highlight", icon: <Ico name="highlight" />, title: "Highlighter", key: "⇧D" },
  { tool: "laser", icon: <Ico name="laser" />, title: "Laser pointer", key: "K" },
];

export function Rail({ store, onImage }: { store: Store; onImage(): void }) {
  const [more, setMore] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!more) return; const f = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setMore(false); }; addEventListener("pointerdown", f); return () => removeEventListener("pointerdown", f); }, [more]);
  const active = (it: Item) => store.tool === it.tool && (it.tool !== "geo" || store.style.geo === it.geo);
  const pick = (it: Item) => { if (it.geo) store.style = { ...store.style, geo: it.geo }; store.setTool(it.tool); setMore(false); };
  const Btn = ({ it }: { it: Item }) => (
    <button className={"pb-tool" + (active(it) ? " on" : "")} onClick={() => pick(it)} title={it.title + (it.key ? ` — ${it.key}` : "")} aria-label={it.title} aria-pressed={active(it)}>{it.icon}</button>
  );
  // a shape picked from "more" takes the last slot, like a recent tool
  const extra = store.tool === "geo" && !SHAPES.includes(store.style.geo) ? MORE.find((m) => m.geo === store.style.geo) : ["line", "highlight", "laser"].includes(store.tool) ? MORE.find((m) => m.tool === store.tool) : undefined;
  return (
    <div className="pb-ui pb-rail" ref={box} onPointerDown={(e) => e.stopPropagation()}>
      <div className="pb-rail-in">
        {MAIN.map((it) => <Btn key={it.tool} it={it} />)}
        <button className="pb-tool" onClick={onImage} title="Picture or video" aria-label="Picture or video"><Ico name="image" /></button>
        <span className="pb-sep" />
        {SHAPES.map((g) => <Btn key={g} it={{ tool: "geo", geo: g, icon: <GeoIcon geo={g} />, title: label(g), key: g === "rectangle" ? "R" : g === "ellipse" ? "O" : undefined }} />)}
        {extra && <Btn it={extra} />}
        <button className={"pb-tool" + (more ? " open" : "")} onClick={() => setMore(!more)} title="More tools" aria-label="More tools" aria-expanded={more}><Ico name="more" size={16} /></button>
      </div>
      {more && (
        <div className="pb-pop pb-more">
          {MORE.map((it) => <Btn key={it.tool + (it.geo || "")} it={it} />)}
        </div>
      )}
    </div>
  );
}

// ---------- the style panel ----------
const FILLS: Fill[] = ["none", "semi", "solid", "pattern"];
const DASHES: Dash[] = ["draw", "dashed", "dotted", "solid"];
const SIZES: Size[] = ["s", "m", "l", "xl"];
const FONTS: Font[] = ["draw", "sans", "serif", "mono"];
const ALIGNS: Align[] = ["start", "middle", "end"];
const HEADS: Head[] = ["none", "arrow", "triangle", "dot", "bar", "diamond"];
const FONT_CSS: Record<Font, string> = { draw: '"Shantell Sans", cursive', sans: '"Geist Variable", sans-serif', serif: "Georgia, serif", mono: '"Geist Mono Variable", monospace' };

export function StylePanel({ store }: { store: Store }) {
  const sel = store.selection().filter(isStyled), first = sel[0] as any;
  const tool = store.tool;
  // what the panel shows: the selection's style, or the next shape's
  const cur = (k: keyof Style) => (first && k in first ? first[k] : store.style[k]);
  const mixed = (k: string) => sel.length > 1 && sel.some((s: any) => k in s && s[k] !== (first as any)[k]);
  const set = (k: keyof Style, v: any) => {
    store.style = { ...store.style, [k]: v };
    if (sel.length) store.transact(() => store.put(...sel.map((s: any) => (k in s || (k === "opacity") ? { ...s, [k]: v } : s))));
    else store.emit();
  };
  const kinds = new Set<string>(sel.length ? sel.map((s) => s.type) : [tool === "geo" ? "geo" : tool === "draw" || tool === "highlight" ? "draw" : tool === "arrow" || tool === "line" ? "arrow" : tool === "text" ? "text" : tool === "note" ? "note" : "geo"]);
  const any = (...k: string[]) => k.some((x) => kinds.has(x));
  const textual = sel.length ? sel.some(hasText) : any("geo", "text", "note", "arrow");
  const dark = store.dark;
  return (
    <div className="pb-ui pb-styles pb-pop" onPointerDown={(e) => e.stopPropagation()}>
      <div className="pb-colors">
        {COLORS.map((c) => <button key={c} className={"pb-sw" + (cur("color") === c && !mixed("color") ? " on" : "")} title={label(c)} aria-label={label(c)} onClick={() => set("color", c)}><i style={{ background: paint(c, dark).stroke }} /></button>)}
      </div>
      <label className="pb-opacity" title="Opacity">
        <input type="range" min={0.1} max={1} step={0.05} value={cur("opacity")} onChange={(e) => set("opacity", +e.target.value)} style={{ ["--v" as any]: `${((cur("opacity") - 0.1) / 0.9) * 100}%` }} />
      </label>
      {any("geo", "draw") && <Row label="fill" items={FILLS} value={cur("fill")} mixed={mixed("fill")} onPick={(v) => set("fill", v)} render={(f) => <FillIcon f={f} />} />}
      {any("geo", "draw", "arrow") && <Row label="stroke" items={DASHES} value={cur("dash")} mixed={mixed("dash")} onPick={(v) => set("dash", v)} render={(d) => <DashIcon d={d} />} />}
      <Row label="size" items={SIZES} value={cur("size")} mixed={mixed("size")} onPick={(v) => set("size", v)} render={(s) => <span className="pb-sz">{s.toUpperCase()}</span>} />
      {textual && <Row label="font" items={FONTS} value={cur("font")} mixed={mixed("font")} onPick={(v) => set("font", v)} render={(f) => <span className="pb-font" style={{ fontFamily: FONT_CSS[f as Font] }}>Aa</span>} />}
      {(any("geo", "text", "note") && textual) && <Row label="align" items={ALIGNS} value={cur("align")} mixed={mixed("align")} onPick={(v) => set("align", v)} render={(a) => <AlignIcon a={a} />} />}
      {any("geo") && <GeoPick value={cur("geo")} onPick={(g) => set("geo", g)} />}
      {any("arrow") && !(sel.length && sel.every((s) => s.type === "arrow" && s.line)) && tool !== "line" && (
        <div className="pb-heads">
          <HeadPick label="start" value={cur("headStart")} onPick={(v) => set("headStart", v)} flip />
          <HeadPick label="end" value={cur("headEnd")} onPick={(v) => set("headEnd", v)} />
        </div>
      )}
    </div>
  );
}
function Row<T extends string>({ label: l, items, value, mixed, onPick, render }: { label: string; items: T[]; value: T; mixed: boolean; onPick(v: T): void; render(v: T): React.ReactNode }) {
  return <div className="pb-row" role="radiogroup" aria-label={l}>{items.map((it) => <button key={it} role="radio" aria-checked={value === it && !mixed} className={"pb-opt" + (value === it && !mixed ? " on" : "")} title={`${l}: ${label(it)}`} onClick={() => onPick(it)}>{render(it)}</button>)}</div>;
}
const FillIcon = ({ f }: { f: Fill }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden><defs><pattern id={"fp" + f} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="4" stroke="currentColor" strokeWidth="1.6" /></pattern></defs>
    <rect x="4" y="4" width="16" height="16" rx="4" fill={f === "solid" ? "currentColor" : f === "pattern" ? `url(#fp${f})` : f === "semi" ? "color-mix(in srgb, currentColor 22%, transparent)" : "none"} fillOpacity={f === "solid" ? 0.45 : 1} stroke="currentColor" strokeWidth="1.7" /></svg>
);
const DashIcon = ({ d }: { d: Dash }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
    {d === "draw" ? <path d="M4 14c3-4 5 2 8-1s5-3 8-1" /> : <path d="M4 12h16" strokeDasharray={d === "dashed" ? "4 3.5" : d === "dotted" ? "0 4" : undefined} />}
  </svg>
);
const AlignIcon = ({ a }: { a: Align }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
    <path d={a === "start" ? "M4 7h16M4 12h10M4 17h13" : a === "end" ? "M4 7h16M10 12h10M7 17h13" : "M4 7h16M7 12h10M5.5 17h13"} />
  </svg>
);
function GeoPick({ value, onPick }: { value: Geo; onPick(g: Geo): void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pb-geo">
      <button className={"pb-opt wide" + (open ? " on" : "")} onClick={() => setOpen(!open)} aria-expanded={open} title="Shape"><GeoIcon geo={value} /><span>{label(value)}</span><Ico name="more" size={12} /></button>
      {open && <div className="pb-geo-grid">{GEOS.map((g) => <button key={g} className={"pb-opt" + (g === value ? " on" : "")} title={label(g)} onClick={() => { onPick(g); setOpen(false); }}><GeoIcon geo={g} /></button>)}</div>}
    </div>
  );
}
function HeadPick({ label: l, value, onPick, flip }: { label: string; value: Head; onPick(h: Head): void; flip?: boolean }) {
  const [open, setOpen] = useState(false);
  const icon = (h: Head) => (
    <svg width="22" height="18" viewBox="0 0 26 18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={flip ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M3 9h17" />
      {h === "arrow" && <path d="M15 4l5 5-5 5" />}{h === "triangle" && <path d="M15 4l6 5-6 5Z" fill="currentColor" />}{h === "dot" && <circle cx="19" cy="9" r="3" fill="currentColor" />}
      {h === "bar" && <path d="M21 4v10" />}{h === "diamond" && <path d="M21 9l-4-4-4 4 4 4Z" fill="currentColor" />}
    </svg>
  );
  return (
    <div className="pb-geo">
      <button className={"pb-opt wide" + (open ? " on" : "")} onClick={() => setOpen(!open)} title={`Arrowhead at the ${l}`}>{icon(value)}<span>{l}</span></button>
      {open && <div className="pb-geo-grid">{HEADS.map((h) => <button key={h} className={"pb-opt" + (h === value ? " on" : "")} title={h} onClick={() => { onPick(h); setOpen(false); }}>{icon(h)}</button>)}</div>}
    </div>
  );
}

// ---------- the right-click menu ----------
export interface MenuState { x: number; y: number; target: string | null }
type Cmds = Record<string, (...a: any[]) => any>;
export function ContextMenu({ store, menu, commands, onClose }: { store: Store; menu: MenuState; commands: Cmds; onClose(): void }) {
  const el = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ x: menu.x, y: menu.y });
  useEffect(() => {
    const r = el.current?.getBoundingClientRect(), host = el.current?.parentElement?.getBoundingClientRect();
    if (r && host) setPos({ x: Math.min(menu.x, host.width - r.width - 8), y: Math.min(menu.y, host.height - r.height - 8) });
    const f = (e: PointerEvent) => { if (!el.current?.contains(e.target as Node)) onClose(); }, k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("pointerdown", f, true); addEventListener("keydown", k); return () => { removeEventListener("pointerdown", f, true); removeEventListener("keydown", k); };
  }, [menu]); // eslint-disable-line react-hooks/exhaustive-deps
  const sel = store.selection(), has = sel.length > 0, mod = navigator.platform.includes("Mac") ? "⌘" : "Ctrl+";
  const one: Shape | null = sel.length === 1 ? sel[0] : null;
  const go = (f: () => void) => () => { onClose(); f(); };
  const Item = ({ label: l, k, on, danger, off }: { label: string; k?: string; on(): void; danger?: boolean; off?: boolean }) => (
    <button className={"pb-mi" + (danger ? " danger" : "")} disabled={off} onClick={go(on)}><span>{l}</span>{k && <kbd>{k}</kbd>}</button>
  );
  return (
    <div ref={el} className="pb-ui pb-menu pb-pop" style={{ left: pos.x, top: pos.y }} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()} role="menu">
      {has ? <>
        {one && hasText(one) && !one.locked && <Item label="edit text" k="Enter" on={() => commands.edit(one.id)} />}
        <Item label="cut" k={mod + "X"} on={commands.cut} off={sel.some((s) => s.locked)} />
        <Item label="copy" k={mod + "C"} on={commands.copy} />
        <Item label="duplicate" k={mod + "D"} on={commands.duplicate} />
        <hr />
        <Item label="bring to front" k="⇧]" on={() => commands.arrange("front")} />
        <Item label="bring forward" k="]" on={() => commands.arrange("forward")} />
        <Item label="send backward" k="[" on={() => commands.arrange("backward")} />
        <Item label="send to back" k="⇧[" on={() => commands.arrange("back")} />
        <hr />
        <Item label={sel.every((s) => s.locked) ? "unlock" : "lock"} k="⇧L" on={commands.toggleLock} />
        <Item label="zoom to selection" k="⇧2" on={commands.zoomToSelection} />
        <hr />
        <Item label="delete" k="Del" danger on={commands.remove} off={sel.some((s) => s.locked)} />
      </> : <>
        <Item label="undo" k={mod + "Z"} on={commands.undo} off={!store.canUndo()} />
        <Item label="redo" k={mod + "⇧Z"} on={commands.redo} off={!store.canRedo()} />
        <hr />
        <Item label="paste" k={mod + "V"} on={commands.paste} />
        <Item label="select all" k={mod + "A"} on={commands.selectAll} />
        <hr />
        <Item label="zoom to fit" k="⇧1" on={commands.zoomToFit} />
        <Item label="zoom to 100%" k="⇧0" on={commands.resetZoom} />
      </>}
    </div>
  );
}
