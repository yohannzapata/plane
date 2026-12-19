import { memo, useEffect, useRef } from "react";
import type { WidgetDef } from "../types";
import { Frame } from "./shapes";
import type { WidgetShape } from "./model";
import type { Store } from "./store";

/** widgets placed while you watch: they pop in once (the ones already there when the canvas opens just appear) */
export const fresh = new Set<string>();

/** The widget catalog, so cards can show their names and framing; the canvas pane keeps it current. */
export const catalog = { list: [] as WidgetDef[], loaded: false, ws: "main", get(type: string) { return this.list.find((w) => w.id === type); } };

/**
 * A Plane widget on the canvas: a content-first card whose page fills it; the name and buttons float above on hover.
 * Its id is the board item's id, so board.json (which Claude and /api/spawn use) and the canvas stay one thing.
 */
export const WidgetView = memo(function WidgetView({ s, store, live, selected, skin, missing, onGrab }: { s: WidgetShape; store: Store; live: boolean; selected: boolean; skin: string; missing: boolean; onGrab(e: React.PointerEvent): void }) {
  const frame = useRef<HTMLIFrameElement>(null), def = catalog.get(s.widget);
  useEffect(() => { if (fresh.has(s.id)) { const t = setTimeout(() => fresh.delete(s.id), 800); return () => clearTimeout(t); } }, [s.id]);
  // fixed once: a skin change is posted to the page instead of reloading it
  const src = useRef(`/widgets/${encodeURIComponent(s.widget)}/index.html?id=${s.id}&skin=${skin}&ws=${catalog.ws}`).current;
  const stop = (e: React.PointerEvent) => e.stopPropagation();
  if (missing) return <Missing s={s} store={store} selected={selected} onGrab={onGrab} />;
  const cls = "cv-win" + (def?.frameless ? " frameless" : def?.header ? " with-header" : "") + (selected ? " sel" : "") + (fresh.has(s.id) ? " fresh" : "");
  return (
    <Frame s={s} className={cls} style={{ opacity: 1 }}>
      {/* drag by the floating name bar: the page under it keeps its own clicks */}
      <div className="cv-bar" onPointerDown={(e) => { if ((e.target as HTMLElement).closest("button")) return; onGrab(e); }}>
        <span className="cv-gl">{def?.icon || "▫"}</span><span className="cv-title">{def?.name || s.widget}</span>
        <span className="acts">
          <button className="ex" title="Export as a .plane package" onPointerDown={stop} onClick={() => Object.assign(document.createElement("a"), { href: `/api/pack/${encodeURIComponent(s.widget)}`, download: s.widget + ".plane" }).click()}>⇩</button>
          <button className="rl" title="Reload widget" onPointerDown={stop} onClick={() => frame.current?.contentWindow?.location.reload()}>↻</button>
          <button className="x" title="Remove from canvas" onPointerDown={stop} onClick={() => store.remove(s.id)}>✕</button>
        </span>
      </div>
      {/* the page takes the pointer only while you're selecting, and not while something is being moved or sized */}
      <iframe ref={frame} src={src} data-widget={s.id} allow="clipboard-read; clipboard-write; microphone; camera; geolocation; fullscreen"
        style={{ pointerEvents: live ? "all" : "none" }} onPointerDown={stop} />
    </Frame>
  );
}, (a, b) => a.s === b.s && a.live === b.live && a.selected === b.selected && a.skin === b.skin && a.missing === b.missing);

/**
 * A widget whose files are gone (its folder in widgets/ was deleted or renamed): a quiet card that says so and offers to
 * take it off the canvas, instead of the server's bare "not found" page. If the folder comes back, the widget does too.
 */
function Missing({ s, store, selected, onGrab }: { s: WidgetShape; store: Store; selected: boolean; onGrab(e: React.PointerEvent): void }) {
  const stop = (e: React.PointerEvent) => e.stopPropagation();
  return (
    <Frame s={s} className={"cv-win cv-missing" + (selected ? " sel" : "")} style={{ opacity: 1 }}>
      <div className="cv-bar" onPointerDown={(e) => { if ((e.target as HTMLElement).closest("button")) return; onGrab(e); }}>
        <span className="cv-gl">▫</span><span className="cv-title">{s.widget}</span>
        <span className="acts"><button className="x" title="Remove from canvas" onPointerDown={stop} onClick={() => store.transact(() => store.remove(s.id))}>✕</button></span>
      </div>
      <div className="cv-missing-body">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5Z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" opacity=".45" /></svg>
        <b>this widget isn't installed</b>
        <span title={`widgets/${s.widget}/`}>its files, <code>widgets/{s.widget}/</code>, are gone. if they come back, it will too.</span>
        <button onPointerDown={stop} onClick={() => store.transact(() => store.remove(s.id))}>remove from canvas</button>
      </div>
    </Frame>
  );
}
