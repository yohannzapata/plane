import type { Store } from "../board/store";
import type { WidgetShape } from "../board/model";
import type { WidgetDef } from "../types";
import { toast } from "./toast";

/**
 * Mods: a widget folder's `mod.js` runs inside Plane's own page and changes the app. Its default export gets the host
 * API below. Mods load once per canvas; everything they add (buttons, CSS, listeners) is taken away when the canvas
 * closes, and editing a mod.js reloads the page.
 */
export interface ModButton { key: string; icon: string; title: string; onClick(): void }
export interface HostDeps {
  store: Store;
  spawn(type: string): void;
  ask(prompt: string): void;
  viewSize(): { w: number; h: number };
  setButtons(fn: (b: ModButton[]) => ModButton[]): void;
}
type Item = { id: string; type: string; x: number; y: number; w: number; h: number; z: number };

export function loadMods(defs: WidgetDef[], deps: HostDeps): () => void {
  const undo: (() => void)[] = [];
  let alive = true;
  const { store } = deps;
  const widgets = () => store.list().filter((s): s is WidgetShape => s.type === "widget");
  const item = (s: WidgetShape): Item => ({ id: s.id, type: s.widget, x: s.x, y: s.y, w: s.w, h: s.h, z: s.z });

  for (const def of defs.filter((d) => d.mod)) {
    const host = {
      board: () => { const c = store.camera; return { view: { x: c.x * c.z, y: c.y * c.z, z: c.z }, items: widgets().map(item) }; },
      selected: () => widgets().filter((s) => store.selected.includes(s.id)).map(item),
      update: (id: string, p: Partial<Pick<Item, "x" | "y" | "w" | "h" | "z">>) => {
        const s = store.get(id); if (!s || s.type !== "widget") return;
        const n = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
        store.transact(() => store.put({ ...s, x: n(p.x, s.x), y: n(p.y, s.y), w: Math.max(80, n(p.w, s.w)), h: Math.max(60, n(p.h, s.h)), z: n(p.z, s.z) }));
      },
      remove: (id: string) => { if (store.get(id)?.type === "widget") store.transact(() => store.remove(id)); },
      spawn: (type: string) => deps.spawn(String(type)),
      select: (id: string) => { store.setTool("select"); store.select([id]); },
      fit: () => { const b = store.boxOf(store.list().map((s) => s.id)); if (b) store.zoomTo(b, deps.viewSize(), { maxZ: 1, pad: 80, animate: true }); },
      panTo: (wx: number, wy: number) => { const v = deps.viewSize(), c = store.camera; store.setCamera({ x: v.w / 2 / c.z - wx, y: v.h / 2 / c.z - wy, z: c.z }); },
      zoomBy: (f: number) => { const v = deps.viewSize(); store.zoomAt(v.w / 2, v.h / 2, store.camera.z * (Number(f) || 1)); },
      element: (id: string) => document.querySelector<HTMLElement>(`.pb-shape[data-id="${CSS.escape(String(id))}"]`),
      toast: (msg: string) => toast(String(msg)),
      addButton: ({ icon, title, onClick }: { icon: string; title: string; onClick(): void }) => {
        const key = def.id + ":" + Math.random().toString(36).slice(2, 7);
        deps.setButtons((b) => [...b, { key, icon: String(icon || "◆").slice(0, 4), title: String(title || def.name), onClick }]);
        undo.push(() => deps.setButtons((b) => b.filter((x) => x.key !== key)));
      },
      addCSS: (css: string) => { const el = document.createElement("style"); el.dataset.mod = def.id; el.textContent = String(css); document.head.append(el); undo.push(() => el.remove()); },
      onKey: (fn: (e: KeyboardEvent) => void) => { const h = (e: KeyboardEvent) => { try { fn(e); } catch (err) { console.error(`mod ${def.id}:`, err); } }; addEventListener("keydown", h); undo.push(() => removeEventListener("keydown", h)); },
      on: (what: "select" | "change", fn: (v: unknown) => void) => {
        let last = what === "select" ? store.selected.join() : "";
        const off = store.subscribe(() => {
          if (what === "select") { const now = store.selected.join(); if (now !== last) { last = now; fn(host.selected()); } }
          else fn(host.board());
        });
        undo.push(off);
      },
      ask: (prompt: string) => deps.ask(String(prompt)),
    };
    import(/* @vite-ignore */ `/widgets/${encodeURIComponent(def.id)}/mod.js?v=${Date.now()}`)
      .then((m) => { if (alive && typeof m.default === "function") m.default(host); })
      .catch((e) => { console.error(`mod ${def.id}:`, e); toast(`The mod “${def.name}” couldn’t start`); });
  }
  return () => { alive = false; undo.splice(0).forEach((f) => f()); };
}
