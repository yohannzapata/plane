import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { Mark } from "./ModelPicker";

// Your real AI plan usage (read from each AI's own usage service by the Plane server):
// "Weekly · 64% used · resets in 16 hours" with a bar per limit.
export interface PlanWindow { label: string; used: number; resetsAt: string | null }
export interface PlanProvider { id: "claude" | "codex"; name: string; plan?: string | null; state: "ok" | "no-sign-in" | "expired" | "error"; note?: string; windows?: PlanWindow[]; models?: PlanWindow[] }

export function usePlanUsage() {
  const [data, setData] = useState<PlanProvider[] | null>(null), [busy, setBusy] = useState(false);
  const load = (fresh = false) => { setBusy(true); api<{ providers: PlanProvider[] }>("/api/plan-usage" + (fresh ? "?fresh=1" : "")).then((r) => setData(r.providers || [])).finally(() => setBusy(false)); };
  useEffect(() => { load(); const t = setInterval(() => load(), 90_000); return () => clearInterval(t); }, []);
  return { data, busy, refresh: () => load(true) };
}

export const resetsIn = (iso: string | null) => {
  if (!iso) return "";
  const s = (Date.parse(iso) - Date.now()) / 1000; if (!(s > 0)) return "resets soon";
  if (s < 3600) return `resets in ${Math.max(1, Math.round(s / 60))}m`;
  if (s < 48 * 3600) { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return `resets in ${h}h${m ? ` ${m}m` : ""}`; }
  return "resets " + new Date(iso).toLocaleDateString([], { weekday: "long" });
};
const barColor = (u: number) => (u >= 90 ? "bg-danger" : u >= 70 ? "bg-[#e8a23a]" : "bg-[#2f7cf6]");

export function Bar({ used, thick = false }: { used: number; thick?: boolean }) {
  return <div className={(thick ? "h-1.5" : "h-1") + " overflow-hidden rounded-full bg-ink/[0.08]"}><div className={"h-full rounded-full " + (thick && used < 70 ? "bg-ink/75" : barColor(used))} style={{ width: Math.min(100, used) + "%", transition: "width .6s var(--spring)" }} /></div>;
}

/** One limit, as a usage row. */
export function LimitRow({ w }: { w: PlanWindow }) {
  return (
    <div className="rounded-[13px] px-3 pt-2 pb-2.5">
      <div className="flex items-baseline gap-2"><span className="flex-1 text-[14px] leading-5">{w.label}</span><span className="text-[13px] tabular-nums text-ink-secondary">{w.used}% used</span></div>
      <div className="mb-2 truncate text-[12px] leading-4 text-ink-secondary">{resetsIn(w.resetsAt) || " "}</div>
      <Bar used={w.used} />
    </div>
  );
}

/** Every connected AI's plan: the weekly limit as a big number and bar, the other limits beside the reset time. */
export function PlanCards({ data }: { data: PlanProvider[] | null }) {
  if (!data) return <div className="h-[132px] animate-pulse rounded-[20px] bg-card" />;
  const shown = data.filter((p) => p.state !== "no-sign-in" || p.id === "claude");
  return (
    <div className="flex flex-col gap-2">
      {shown.map((p) => {
        const all = [...(p.windows || []), ...(p.models || [])], hero = all.find((w) => w.label === "Weekly") || all[0], rest = all.filter((w) => w !== hero);
        return (
          <div key={p.id} className="rounded-[20px] bg-card px-5 pt-4 pb-4">
            <div className="flex items-center gap-2">
              <Mark provider={p.id} size={16} /><span className="text-[15px] font-medium">{p.name}</span>
              {p.plan && <span className="rounded-full bg-app px-2 py-0.5 text-[11.5px] text-ink-secondary shadow-[inset_0_0_0_1px_rgb(29_28_26/0.06)]">{p.plan}</span>}
              <span className="flex-1" />{hero && <span className="text-[13px] text-ink-secondary">{hero.label}</span>}
            </div>
            {p.state === "ok" && hero ? (
              <>
                <div className="mt-2.5 mb-2 flex items-baseline gap-1.5"><span className="text-[28px] leading-8 font-medium tracking-tight tabular-nums">{hero.used}%</span><span className="text-[15px] text-ink-secondary">used</span></div>
                <Bar used={hero.used} thick />
                <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-ink-secondary tabular-nums">
                  {hero.resetsAt && <span className="first-letter:uppercase">{resetsIn(hero.resetsAt)}</span>}
                  {rest.map((w) => <span key={w.label} title={resetsIn(w.resetsAt)} className={w.used >= 90 ? "text-danger" : w.used >= 70 ? "text-[#c2620a]" : ""}>{w.label} {w.used}%</span>)}
                </div>
              </>
            ) : <div className="mt-2 text-[13px] leading-[18px] text-ink-secondary">{p.state === "ok" ? "No limits reported for this plan." : p.note}</div>}
          </div>
        );
      })}
    </div>
  );
}
