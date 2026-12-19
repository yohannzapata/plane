import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";

interface Ask { title: string; body?: string; ok?: string; cancel?: string; danger?: boolean }

function Dialog({ a, done }: { a: Ask; done(v: boolean): void }) {
  const okBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    okBtn.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); } };
    addEventListener("keydown", k, true); return () => removeEventListener("keydown", k, true);
  }, [done]);
  return (
    <div className="fixed inset-0 z-[200] grid place-items-center bg-scrim p-6 backdrop-blur-[2px] animate-fade-in" onPointerDown={(e) => e.target === e.currentTarget && done(false)}>
      <div role="alertdialog" aria-modal="true" aria-label={a.title} className="sheet-in w-[min(400px,100%)] rounded-[28px] bg-app p-6 pb-5 text-ink shadow-2xl">
        <h2 className="m-0 text-[17px] leading-6 font-medium tracking-tight">{a.title}</h2>
        {a.body && <p className="mt-1.5 mb-0 text-[14px] leading-5 whitespace-pre-line text-ink-secondary">{a.body}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={() => done(false)} className="h-9 rounded-full bg-card px-4 text-[14px] font-medium hover:bg-raised-hover">{a.cancel || "cancel"}</button>
          <button ref={okBtn} type="button" onClick={() => done(true)} className={"h-9 rounded-full px-4 text-[14px] font-medium text-white hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 " + (a.danger ? "bg-danger" : "bg-ink !text-app")}>{a.ok || "ok"}</button>
        </div>
      </div>
    </div>
  );
}

/** An in-app confirm (instead of the window's own box). Resolves true when confirmed. */
export function ask(a: Ask): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement("div"); document.body.appendChild(host);
    const root = createRoot(host);
    const done = (v: boolean) => { root.unmount(); host.remove(); resolve(v); };
    root.render(<Dialog a={a} done={done} />);
  });
}
