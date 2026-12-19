import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { Mascot } from "./Mascot";

declare global { interface Window { planeWindow?: { minimize(): void; toggleMaximize(): void; close(): void; state(): Promise<{ maximized: boolean }>; onMaximized(fn: (v: boolean) => void): () => void } } }

const CAPTION = "flex h-7 w-11 items-center justify-center text-ink-secondary hover:bg-raised hover:text-ink active:bg-raised/60";

/** The window's frame bar, as thin as the caption buttons allow: the whole bar drags the window, the name sits in the middle,
 * Settings and the window's own minimize, maximize and close buttons close the right end. */
export function TitleBar({ busy, title, onSettings }: { busy: boolean; title: string; onSettings(): void }) {
  const w = window.planeWindow, [max, setMax] = useState(false);
  useEffect(() => { if (!w) return; let alive = true; w.state().then((s) => alive && setMax(s.maximized)); const off = w.onMaximized(setMax); return () => { alive = false; off(); }; }, [w]);
  return (
    <header data-title-bar className="drag relative grid h-7 flex-none select-none grid-cols-[1fr_auto_1fr] items-center bg-frame">
      <span />
      <div className="flex min-w-0 items-center justify-center gap-1.5 px-2 text-[12px] font-medium text-ink-secondary">
        <Mascot size={18} busy={busy} />
        <span className="min-w-0 max-w-[40vw] truncate">{title || "plane"}</span>
      </div>
      <div className={"no-drag flex items-center justify-end gap-0.5 " + (w ? "pr-[140px]" : "pr-2")}>
        <button type="button" onClick={onSettings} aria-label="Settings" title="Settings" className="flex size-[22px] items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-ink/[0.07] hover:text-ink"><Icon name="gear" size={15} /></button>
      </div>
      {w && (
        <div className="no-drag absolute top-0 right-0 z-40 flex items-stretch">
          <button type="button" aria-label="Minimize" title="Minimize" className={CAPTION} onClick={() => w.minimize()}><Icon name="minus" size={14} /></button>
          <button type="button" aria-label={max ? "Restore" : "Maximize"} title={max ? "Restore" : "Maximize"} className={CAPTION} onClick={() => w.toggleMaximize()}><Icon name={max ? "restore" : "maxi"} size={12} /></button>
          <button type="button" aria-label="Close" title="Close" className={CAPTION + " hover:!bg-danger/25 hover:!text-danger"} onClick={() => w.close()}><Icon name="x" size={15} /></button>
        </div>
      )}
    </header>
  );
}
