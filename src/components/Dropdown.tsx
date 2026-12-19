import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

export interface Option { value: string; label: string; hint?: string; icon?: ReactNode }

/**
 * A dropdown: a quiet chip showing the choice and a chevron; clicking opens a small menu drawn over everything
 * (below the chip, or above it when there is no room), with a check on the current choice.
 * Arrow keys move, Enter picks, Esc closes. Used instead of the window's own select boxes.
 */
export function Dropdown({ value, options, onChange, label, width = 220, onHighlight }: { value: string; options: Option[]; onChange(v: string): void; label: string; width?: number; onHighlight?(v: string): void }) {
  const [open, setOpen] = useState(false), [pos, setPos] = useState<React.CSSProperties>({}), [hi, setHi] = useState(0);
  const btn = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const cur = options.find((o) => o.value === value) ?? options[0];
  const place = () => {
    const r = btn.current?.getBoundingClientRect(); if (!r) return;
    const below = innerHeight - r.bottom - 12, above = r.top - 12, up = below < Math.min(280, options.length * 36 + 16) && above > below;
    const right = Math.max(8, innerWidth - r.right);
    setPos(up ? { bottom: innerHeight - r.top + 6, right, maxHeight: Math.min(320, above), transformOrigin: "bottom right" } : { top: r.bottom + 6, right, maxHeight: Math.min(320, below), transformOrigin: "top right" });
  };
  const show = () => { place(); setHi(Math.max(0, options.findIndex((o) => o.value === value))); setOpen(true); };
  const pick = (v: string) => { setOpen(false); if (v !== value) onChange(v); btn.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    const f = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); setOpen(false); btn.current?.focus(); }
      if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(options.length - 1, h + 1)); }
      if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
      if (e.key === "Enter") { e.preventDefault(); const o = options[hi]; if (o) pick(o.value); }
    };
    addEventListener("pointerdown", f, true); addEventListener("keydown", k, true); addEventListener("resize", place);
    return () => { removeEventListener("pointerdown", f, true); removeEventListener("keydown", k, true); removeEventListener("resize", place); };
  }, [open, hi, options]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) menu.current?.querySelector<HTMLElement>(`[data-i="${hi}"]`)?.scrollIntoView({ block: "nearest" }); if (open && options[hi]) onHighlight?.(options[hi].value); }, [hi, open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <button ref={btn} type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => { if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); show(); } }}
        className={"press flex h-8 max-w-[190px] min-w-0 flex-none items-center gap-1.5 rounded-full pr-2 pl-3 text-[13px] text-ink shadow-[inset_0_0_0_1px_rgb(29_28_26/0.07)] hover:bg-ink/[0.035] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus " + (open ? "bg-ink/[0.05]" : "")}>
        {cur?.icon}<span className="truncate">{cur?.label ?? "—"}</span>
        <Icon name="chev" size={11} className={"flex-none text-ink-tertiary transition-transform " + (open ? "-rotate-90" : "rotate-90")} />
      </button>
      {open && createPortal(
        <div ref={menu} role="listbox" aria-label={label} style={{ ...pos, width }} className="pop fixed z-[170] overflow-y-auto rounded-[18px] bg-menu p-1.5 text-ink shadow-2xl ring-1 ring-composer-ring">
          {options.map((o, i) => (
            <button key={o.value || "_"} data-i={i} type="button" role="option" aria-selected={o.value === value} onMouseEnter={() => setHi(i)} onClick={() => pick(o.value)}
              className={"flex min-h-9 w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left " + (i === hi ? "bg-menu-hover" : "")}>
              {o.icon}
              <span className="min-w-0 flex-1"><span className="block truncate text-[14px] leading-5">{o.label}</span>{o.hint && <span className="block truncate text-[12px] leading-4 text-ink-tertiary">{o.hint}</span>}</span>
              {o.value === value && <Icon name="check" size={14} className="flex-none" />}
            </button>
          ))}
        </div>, document.body)}
    </>
  );
}
