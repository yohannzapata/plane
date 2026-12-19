import type { ReactNode } from "react";
import { Icon } from "./Icon";

/** A window over the canvas: big rounded sheet, lowercase title, close at the top right. */
export function Popup({ title, sub, onClose, children, width = 720 }: { title: string; sub?: string; onClose(): void; children: ReactNode; width?: number }) {
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-scrim p-5 backdrop-blur-[2px] animate-fade-in" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={title} style={{ width: `min(${width}px, 100%)` }} className="sheet-in flex h-[min(700px,100%)] flex-col overflow-hidden rounded-[28px] bg-app shadow-2xl">
        <div className="flex flex-none items-start gap-3 px-7 pt-6 pb-1">
          <div className="min-w-0 flex-1"><h2 className="m-0 text-[22px] font-medium tracking-tight">{title}</h2>{sub && <div className="mt-1 text-[14px] text-ink-secondary">{sub}</div>}</div>
          <button onClick={onClose} aria-label="Close" className="grid size-9 flex-none place-items-center rounded-full text-ink-secondary shadow-[inset_0_0_0_1px_rgb(29_28_26/0.08)] hover:bg-ink/[0.05] hover:text-ink"><Icon name="x" size={15} /></button>
        </div>
        <div className="relative min-h-0 flex-1 px-3">{children}</div>
      </div>
    </div>
  );
}
