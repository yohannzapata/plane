import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { Board } from "../board/Board";
import { type Pt, pt } from "../board/geometry";
import { fromTldraw } from "../board/migrate";
import { MIN_H, MIN_W, type Shape, uid, type WidgetShape } from "../board/model";
import { Store } from "../board/store";
import { catalog, fresh } from "../board/widget";
import { ask } from "../lib/confirm";
import { api } from "../lib/api";
import { subscribe } from "../lib/events";
import { toast } from "../lib/toast";
import type { Board as BoardData, Item, WidgetDef } from "../types";
import { loadMods, type ModButton } from "../lib/mods";

// Plane's canvas: draw, write, add shapes, drop or paste pictures and videos, and place widgets. Widgets stay in step with
// data/board.json (which Claude and /api/spawn use); the drawing is saved in data/canvas.json, pictures and videos in data/media.
const MAX_FILE = 1024 * 1024 * 1024;

export function CanvasPane({ onAsk, compact = false, ws = "main" }: { onAsk(p: string): void; visible?: boolean; compact?: boolean; ws?: string }) {
  catalog.ws = ws; // one canvas per workspace: App remounts this when the workspace changes
  const [store] = useState(() => new Store());
  const [catalogList, setCatalog] = useState<WidgetDef[]>([]), [ready, setReady] = useState(false);
  const [modButtons, setModButtons] = useState<ModButton[]>([]);
  const [menu, setMenu] = useState<"add" | null>(null), [skin, setSkin] = useState(document.documentElement.dataset.skin || "grok");
  const host = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null), askRef = useRef(onAsk); askRef.current = onAsk;
  const W = useRef(ws).current, inWs = (url: string) => url + "?ws=" + encodeURIComponent(W); // fixed for this canvas's life

  const loadCatalog = async () => { const c = await api<WidgetDef[]>("/api/widgets"); catalog.list = c; catalog.loaded = true; setCatalog(c); store.emit(); };
  const viewSize = () => { const r = host.current?.getBoundingClientRect(); return { w: r?.width || innerWidth, h: r?.height || innerHeight }; };
  const viewCenter = (): Pt => { const v = viewSize(), c = store.camera; return pt(v.w / 2 / c.z - c.x, v.h / 2 / c.z - c.y); };

  /**
   * Where a new widget goes: the free spot nearest the middle of what you're looking at, clear of everything else on the
   * canvas (with a little air around it), so it never lands on top of your notes or drawings.
   */
  const freeSpot = (w: number, h: number, except?: string): Pt => {
    const c = viewCenter(), pad = 32, step = 40;
    const boxes = store.list().filter((s) => s.id !== except).map((s) => store.boxOf([s.id])!).filter(Boolean);
    const clear = (x: number, y: number) => boxes.every((b) => x + w + pad <= b.x || b.x + b.w + pad <= x || y + h + pad <= b.y || b.y + b.h + pad <= y);
    const x0 = Math.round(c.x - w / 2), y0 = Math.round(c.y - h / 2);
    if (clear(x0, y0)) return pt(x0, y0);
    // look outwards ring by ring, nearest first
    for (let r = 1; r < 40; r++) {
      const ring: Pt[] = [];
      for (let i = -r; i <= r; i++) ring.push(pt(i, -r), pt(i, r), pt(-r, i), pt(r, i));
      ring.sort((a, b) => Math.hypot(a.x, a.y * 1.4) - Math.hypot(b.x, b.y * 1.4)); // prefer beside over above/below
      for (const q of ring) { const x = x0 + q.x * step, y = y0 + q.y * step; if (clear(x, y)) return pt(x, y); }
    }
    return pt(x0, y0);
  };
  /** Bring a box into view if it's (partly) out of it, without zooming in. */
  const reveal = (id: string) => {
    const b = store.boxOf([id]); if (!b) return;
    const v = viewSize(), c = store.camera, vx = -c.x, vy = -c.y, vw = v.w / c.z, vh = v.h / c.z, m = 60 / c.z;
    if (b.x >= vx + m && b.y >= vy + m && b.x + b.w <= vx + vw - m && b.y + b.h <= vy + vh - m) return;
    store.zoomTo(b, v, { maxZ: c.z, pad: 100 });
  };
  /** Put a widget where you are looking, in free space, and select it. */
  const spawnIn = (type: string) => {
    const def = catalog.get(type); if (!def || !def.view) return;
    const id = Math.random().toString(36).slice(2, 9), at = freeSpot(def.w, def.h);
    fresh.add(id);
    store.transact(() => store.put({ id, type: "widget", widget: type, x: Math.round(at.x), y: Math.round(at.y), w: def.w, h: def.h, rot: 0, z: store.topZ() + 1, opacity: 1 } as WidgetShape));
    store.setTool("select"); store.select([id]); reveal(id);
  };

  /** Pictures and videos: shown at once from memory, saved by the Plane server, then swapped for the saved copy. */
  const addFiles = async (files: File[], at: Pt) => {
    let off = 0;
    for (const f of files) {
      if (f.size > MAX_FILE) { toast(`${f.name} is too big (1 GB at most)`); continue; }
      const video = f.type.startsWith("video/"), local = URL.createObjectURL(f);
      const nat = await natural(local, video).catch(() => null);
      if (!nat) { URL.revokeObjectURL(local); toast(`Couldn’t open ${f.name}`); continue; }
      // natural size, but never bigger than most of the view
      const v = viewSize(), z = store.camera.z, k = Math.min(1, (v.w * 0.6) / z / nat.w, (v.h * 0.6) / z / nat.h);
      const w = Math.round(nat.w * k), h = Math.round(nat.h * k), id = uid();
      const shape = { id, x: Math.round(at.x - w / 2 + off), y: Math.round(at.y - h / 2 + off), w, h, rot: 0, z: store.topZ() + 1, opacity: 1, name: f.name, ...(video ? { type: "video", time: 0 } : { type: "image" }) } as Shape;
      off += 24;
      store.as("quiet", () => store.put({ ...shape, src: local, uploading: true } as Shape));
      store.select([id]);
      fetch(inWs("/api/media"), { method: "POST", headers: { "content-type": f.type || "application/octet-stream" }, body: f })
        .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok || !j.src) throw new Error(j.error || "Couldn’t save that file"); return j.src as string; })
        .then((src) => {
          const cur = store.get(id); if (!cur) return; // removed while it was saving
          // the placeholder leaves quietly; the saved picture arrives as one step you can undo
          store.as("quiet", () => store.remove(id));
          store.transact(() => store.put({ ...cur, src, uploading: undefined } as Shape));
          if (!store.selected.length) store.select([id]);
        })
        .catch((e) => { store.as("quiet", () => store.remove(id)); toast(e.message || "Couldn’t save that file"); })
        .finally(() => setTimeout(() => URL.revokeObjectURL(local), 4000));
    }
  };

  // ---- load the canvas, and keep it in step with the server ----
  useEffect(() => {
    let alive = true, boardTimer = 0, canvasTimer = 0, viewTimer = 0;
    (window as any).planeBoard = store; // the live canvas, for mods and for checking things from the console
    const known = new Set<string>(); // board items this window has seen: anything else on the server is new (from Claude) and is kept

    const widgets = () => store.list().filter((s): s is WidgetShape => s.type === "widget");
    /** Make the canvas show exactly the board's widgets (new ones from Claude appear, removed ones go, moved ones move). */
    let opened = false; // the first board load just shows what's there; widgets arriving after it are new
    const applyBoard = (b: BoardData) => {
      if (!alive || !b || !Array.isArray(b.items)) return; // locked, or already left
      const placed: string[] = [];
      store.as("remote", () => {
        const items = new Map(b.items.map((i) => [i.id, i]));
        const gone = widgets().filter((s) => !items.has(s.id)).map((s) => s.id);
        if (gone.length) store.remove(...gone);
        let top = store.topZ();
        for (const it of b.items) {
          known.add(it.id);
          const s = store.get(it.id) as WidgetShape | undefined, w = Math.max(MIN_W, it.w), h = Math.max(MIN_H, it.h);
          if (!s) {
            if (opened) fresh.add(it.id);
            // made by Claude (or /api/spawn) without a place: put it in free space where you're looking
            const at = it.auto ? freeSpot(w, h) : pt(it.x, it.y);
            if (it.auto) placed.push(it.id);
            store.put({ id: it.id, type: "widget", widget: it.type, x: Math.round(at.x), y: Math.round(at.y), w, h, rot: 0, z: it.z ?? ++top, opacity: 1 });
          }
          else if (it.auto) continue; // already placed here; the saved board catches up
          else if (s.x !== it.x || s.y !== it.y || s.w !== w || s.h !== h || s.widget !== it.type || (it.z != null && s.z !== it.z)) store.put({ ...s, x: it.x, y: it.y, w, h, widget: it.type, z: it.z ?? s.z });
        }
      });
      if (placed.length) {
        saveBoard(); // the board learns where they went (and drops "auto")
        if (opened) { store.setTool("select"); store.select(placed); reveal(placed[placed.length - 1]); }
      }
      opened = true;
    };
    const itemsNow = (): Item[] => widgets().map((s) => ({ id: s.id, type: s.widget, x: Math.round(s.x), y: Math.round(s.y), w: Math.round(s.w), h: Math.round(s.h), z: s.z }));
    const writeBoard = async () => {
      const server = await api<BoardData>(inWs("/api/board")); if (!Array.isArray(server.items)) return;
      const mine = itemsNow(), ids = new Set(mine.map((i) => i.id));
      const fresh = server.items.filter((i) => !ids.has(i.id) && !known.has(i.id)); // placed by Claude a moment ago: keep them
      mine.forEach((i) => known.add(i.id));
      await api(inWs("/api/board"), "PUT", { ...server, items: [...mine, ...fresh] });
    };
    const writeCanvas = () => {
      const doc = store.serialize(); doc.shapes = doc.shapes.filter((s: any) => !s.uploading); // a picture still saving isn't written yet
      return fetch(inWs("/api/canvas"), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(doc) });
    };
    const saveBoard = () => { clearTimeout(boardTimer); boardTimer = window.setTimeout(() => { boardTimer = 0; writeBoard(); }, 250); };
    const saveCanvas = () => { clearTimeout(canvasTimer); canvasTimer = window.setTimeout(() => { canvasTimer = 0; writeCanvas(); }, 600); };
    // before the window switches or locks this workspace, write whatever is still waiting to be saved
    (window as any).planeFlush = async () => {
      const jobs: Promise<unknown>[] = [];
      if (boardTimer) { clearTimeout(boardTimer); boardTimer = 0; jobs.push(writeBoard()); }
      if (canvasTimer) { clearTimeout(canvasTimer); canvasTimer = 0; jobs.push(writeCanvas()); }
      await Promise.allSettled(jobs);
    };
    const saveView = () => { clearTimeout(viewTimer); viewTimer = window.setTimeout(() => { const c = store.camera; api(inWs("/api/board/view"), "PUT", { x: c.x * c.z, y: c.y * c.z, z: c.z }); }, 500); };

    (async () => {
      await loadCatalog();
      const [snap, board] = await Promise.all([api<any>(inWs("/api/canvas")), api<BoardData>(inWs("/api/board"))]);
      if (!alive) return;
      const v = board.view || { x: 0, y: 0, z: 1 };
      store.setCamera({ x: v.x / v.z, y: v.y / v.z, z: v.z });
      if (snap?.format === "plane-canvas" && Array.isArray(snap.shapes)) store.load(snap.shapes.filter((s: any) => s && s.id && s.type && s.type !== "widget"));
      else if (snap?.document?.store) {
        // drawn while Plane used tldraw: brought over once, and saved in Plane's own format
        const { shapes, skipped } = fromTldraw(snap);
        store.load(shapes); setTimeout(writeCanvas, 0);
        if (skipped) toast(`${skipped} older drawing${skipped > 1 ? "s" : ""} couldn’t be brought over`);
      }
      applyBoard(board);
      setReady(true);
    })();

    const unDoc = store.onDoc((_mine, all) => {
      if (!alive) return;
      if (all.some((id) => known.has(id) || store.get(id)?.type === "widget")) saveBoard();
      if (all.some((id) => !(known.has(id) || store.get(id)?.type === "widget"))) saveCanvas();
    });
    const unCam = store.onCamera(saveView);

    const unsub = subscribe((ev: any) => {
      if (ev.type === "board") api<BoardData>(inWs("/api/board")).then(applyBoard);
      if (ev.type === "catalog") loadCatalog();
      if (ev.type === "mod") location.reload(); // a mod.js changed: start it again
      if (ev.type === "widget") document.querySelectorAll<HTMLIFrameElement>("iframe[data-widget]").forEach((f) => { if (f.src.includes(`/widgets/${encodeURIComponent(ev.id)}/`)) f.contentWindow?.location.reload(); });
    });

    // what widget pages ask of the host (sdk.js)
    const onMessage = (e: MessageEvent) => {
      const m = e.data; if (!m || !m.plane) return;
      const frame = [...document.querySelectorAll<HTMLIFrameElement>("iframe[data-widget]")].find((f) => f.contentWindow === e.source);
      const s = frame && (store.get(frame.dataset.widget!) as WidgetShape | undefined);
      if (m.cmd === "spawn") spawnIn(String(m.type));
      if (m.cmd === "ask") askRef.current(String(m.prompt || ""));
      if (m.cmd === "title" && frame) { const t = frame.closest(".cv-win")?.querySelector(".cv-title"); if (t) t.textContent = String(m.title).slice(0, 80); }
      if (m.cmd === "resize" && s) store.transact(() => store.patch<WidgetShape>(s.id, { w: Math.min(4000, Math.max(MIN_W, +m.w || s.w)), h: Math.min(4000, Math.max(MIN_H, +m.h || s.h)) }));
      // plane.autosize(): the card follows the page's content height (plus the inline header, if it has one)
      if (m.cmd === "fit" && s) { const h = Math.min(4000, Math.max(MIN_H, Math.round(+m.h || 0) + (catalog.get(s.widget)?.header ? 44 : 0))); if (Math.abs(h - s.h) > 1) store.as("quiet", () => store.patch<WidgetShape>(s.id, { h })); }
    };
    // a click inside a widget's page never reaches the canvas; the window loses focus instead, so select the widget then
    const onBlur = () => setTimeout(() => { const f = document.activeElement as HTMLIFrameElement | null; if (f?.dataset?.widget) { store.setTool("select"); store.select([f.dataset.widget]); } });
    addEventListener("message", onMessage); addEventListener("blur", onBlur);
    return () => { alive = false; (window as any).planeFlush?.(); delete (window as any).planeFlush; if ((window as any).planeBoard === store) delete (window as any).planeBoard; unDoc(); unCam(); unsub(); removeEventListener("message", onMessage); removeEventListener("blur", onBlur); clearTimeout(viewTimer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the chat profile can find a widget on the canvas or place another of its kind; "+" opens the add menu
  useEffect(() => {
    const find = (ev: Event) => { const type = (ev as CustomEvent).detail, s = store.list().find((x) => x.type === "widget" && x.widget === type); if (!s) return spawnIn(type); store.setTool("select"); store.select([s.id]); store.zoomTo(store.boxOf([s.id])!, viewSize(), { maxZ: 1 }); };
    const place = (ev: Event) => spawnIn((ev as CustomEvent).detail);
    const add = () => setMenu("add");
    addEventListener("plane-find", find); addEventListener("plane-place", place); addEventListener("plane-add-widget", add);
    return () => { removeEventListener("plane-find", find); removeEventListener("plane-place", place); removeEventListener("plane-add-widget", add); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // the skin follows into the canvas and every widget
  useEffect(() => {
    const f = () => { const s = document.documentElement.dataset.skin || "grok"; setSkin(s); document.querySelectorAll<HTMLIFrameElement>("iframe[data-widget]").forEach((fr) => fr.contentWindow?.postMessage({ plane: true, cmd: "skin", skin: s }, "*")); };
    addEventListener("plane-skin", f); return () => removeEventListener("plane-skin", f);
  }, []);

  const install = async (f: File) => {
    let pkg: any; try { pkg = JSON.parse(await f.text()); } catch { return toast("That is not a .plane package"); }
    if (!pkg || pkg.plane !== 1) return toast("That is not a .plane package");
    const exists = catalogList.some((c) => c.id === pkg.id), runsMod = Object.keys(pkg.files || {}).includes("mod.js");
    if (!(await ask({ title: `${exists ? "replace" : "install"} “${pkg.name || pkg.id}”?`, body: `packages run code with full access to this canvas${runsMod ? ", and this one includes a mod that changes the app itself" : ""}. only install packages you trust.`, ok: exists ? "replace" : "install" }))) return;
    const r = await api<{ id: string; error?: string }>("/api/install", "POST", pkg); if (r.error) return toast(r.error);
    await loadCatalog(); toast(`Installed ${pkg.name || r.id}`);
  };
  const views = catalogList.filter((c) => c.view);
  // mods (a widget folder's mod.js) run once the catalog is known; a new or removed mod reloads them all
  const modIds = catalogList.filter((c) => c.mod).map((c) => c.id).join();
  useEffect(() => {
    if (!modIds) return;
    return loadMods(catalogList, { store, spawn: spawnIn, ask: (p) => askRef.current(p), viewSize, setButtons: setModButtons });
  }, [modIds]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    // .plane packages are caught before the canvas sees the drop; pictures and videos go on to it
    <div ref={host} className="absolute inset-0 isolate" style={{ opacity: ready ? 1 : 0, transition: "opacity .2s" }}
      onDropCapture={(ev) => { const f = [...ev.dataTransfer.files].find((x) => x.name.endsWith(".plane")); if (f) { ev.preventDefault(); ev.stopPropagation(); install(f); } }}>
      <Board store={store} skin={skin} compact={compact} onFiles={addFiles} />
      {modButtons.length > 0 && document.getElementById("plane-mod-slot") && createPortal(
        <>
          <span className="mx-0.5 h-4 w-px bg-ink/[0.08]" />
          {modButtons.map((b) => <button key={b.key} type="button" title={b.title} aria-label={b.title} onClick={() => { try { b.onClick(); } catch (e) { console.error(e); } }}
            className="grid size-8 place-items-center rounded-full text-[15px] text-ink-secondary transition-colors hover:bg-ink/[0.05] hover:text-ink">{b.icon}</button>)}
        </>, document.getElementById("plane-mod-slot")!)}
      {menu && (
        <>
          <div className="fixed inset-0 z-[55]" onPointerDown={() => setMenu(null)} />
          <div className="pop absolute top-[60px] left-3 z-[56] max-h-[60%] w-[280px] overflow-y-auto rounded-2xl bg-menu p-1.5 shadow-xl ring-1 ring-composer-ring [transform-origin:top_left]">
            {!views.length && <div className="p-3 text-[13px] leading-relaxed text-ink-secondary">No widgets installed yet. Ask Claude to build one, or import a .plane package.</div>}
            {views.map((w) => <Row key={w.id} icon={w.icon} name={w.name} desc={w.description} onClick={() => { setMenu(null); spawnIn(w.id); }} />)}
            <Row icon="⇧" name="Import package…" desc="Install a .plane file, or drop one on the canvas" onClick={() => { setMenu(null); file.current?.click(); }} />
          </div>
        </>
      )}
      <input ref={file} type="file" accept=".plane" hidden onChange={(ev) => { const f = ev.target.files?.[0]; if (f) install(f); ev.target.value = ""; }} />
    </div>
  );
}

/** a picture's or video's own size */
function natural(src: string, video: boolean): Promise<{ w: number; h: number }> {
  return new Promise((ok, fail) => {
    if (video) { const v = document.createElement("video"); v.preload = "metadata"; v.muted = true; v.onloadedmetadata = () => ok({ w: v.videoWidth || 640, h: v.videoHeight || 360 }); v.onerror = () => ok({ w: 640, h: 360 }); v.src = src; }
    else { const i = new Image(); i.onload = () => ok({ w: i.naturalWidth || 400, h: i.naturalHeight || 300 }); i.onerror = fail; i.src = src; }
  });
}

const Row = ({ icon, name, desc, onClick }: { icon: string; name: string; desc: string; onClick(): void }) => (
  <button onClick={onClick} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-menu-hover">
    <span className="grid size-8 flex-none place-items-center rounded-lg bg-card">{icon}</span>
    <span className="min-w-0"><span className="block truncate text-[14px] font-medium">{name}</span><span className="block truncate text-[12px] text-ink-secondary">{desc}</span></span>
  </button>
);
