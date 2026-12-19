import { useEffect, useState, type ReactNode } from "react";
import { ask } from "../lib/confirm";
import { api } from "../lib/api";
import { subscribe } from "../lib/events";
import { toast } from "../lib/toast";
import type { Routine } from "../types";
import { Dropdown } from "./Dropdown";
import { Icon } from "./Icon";

const DAYS = ["S", "M", "T", "W", "T", "F", "S"];
const blank = (): Routine => ({ id: "", name: "", prompt: "", enabled: true, chat: "", last: 0, next: null, schedule: { type: "daily", time: "08:00", days: [1, 2, 3, 4, 5], every: 120, at: "" } });
const describe = (r: Routine) => {
  const s = r.schedule; if (s.type === "interval") return "every " + (s.every % 60 === 0 ? s.every / 60 + " h" : s.every + " min");
  if (s.type === "once") return "once, " + (s.at ? new Date(s.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "no time set");
  const d = s.days; return (d.length === 0 || d.length === 7 ? "every day" : d.length === 5 && !d.includes(0) && !d.includes(6) ? "weekdays" : d.map((x) => "SMTWTFS"[x]).join(" ")) + " at " + s.time;
};
// no days saved means every day: show all seven picked
const withDays = (r: Routine): Routine => (r.schedule.days.length ? r : { ...r, schedule: { ...r.schedule, days: [0, 1, 2, 3, 4, 5, 6] } });
const status = (r: Routine) => (!r.enabled ? "paused" : r.next ? "next " + new Date(r.next).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "finished");

// the same vocabulary as the chat profile: a quiet label over a rounded card of rows
const Label = ({ children }: { children: ReactNode }) => <div className="mt-5 mb-1.5 px-1 text-[13px] leading-[18px] text-ink/[0.68] first:mt-0">{children}</div>;
const Card = ({ children }: { children: ReactNode }) => <div className="flex flex-col gap-px rounded-[18px] bg-card p-1">{children}</div>;
const FIELD = "w-full rounded-[13px] bg-transparent px-3 py-2.5 text-[14px] leading-5 outline-none placeholder:text-ink-tertiary focus:bg-app";
const Switch = ({ on, onChange, label }: { on: boolean; onChange(v: boolean): void; label: string }) => (
  <button role="switch" aria-checked={on} aria-label={label} onClick={(e) => { e.stopPropagation(); onChange(!on); }} className={"relative h-[22px] w-10 flex-none rounded-full transition-colors " + (on ? "bg-ink" : "bg-ink/[0.14]")}><i className={"absolute top-[3px] size-4 rounded-full bg-app shadow transition-all " + (on ? "left-[21px]" : "left-[3px]")} /></button>
);
const Seg = ({ value, options, onChange }: { value: string; options: [string, string][]; onChange(v: string): void }) => (
  <div className="relative flex rounded-full bg-ink/[0.05] p-0.5">
    {options.map(([v, l]) => <button key={v} type="button" onClick={() => onChange(v)} className={"relative h-8 flex-1 rounded-full text-[13px] transition-colors " + (value === v ? "bg-app text-ink shadow-sm" : "text-ink-secondary hover:text-ink")}>{l}</button>)}
  </div>
);

/** With `chat`, only that chat's routines: new ones belong to it and run inside it. */
export function RoutinesPane({ onOpenChat, chat }: { onOpenChat?(id: string): void; chat?: string }) {
  const [all, setList] = useState<Routine[]>([]);
  const list = chat ? all.filter((r) => r.chat === chat) : all;
  const [edit, setEdit] = useState<Routine | null>(null);
  const load = async () => setList(await api<Routine[]>("/api/routines"));
  useEffect(() => { load(); return subscribe((ev) => { if (ev.type === "routines") load(); }); }, []);
  const save = async (next: Routine[]) => { setList(await api<Routine[]>("/api/routines", "PUT", chat ? [...all.filter((r) => r.chat !== chat), ...next] : next)); };

  if (edit) {
    const s = edit.schedule, set = (p: Partial<Routine>) => setEdit({ ...edit, ...p }), sch = (p: Partial<Routine["schedule"]>) => setEdit({ ...edit, schedule: { ...s, ...p } });
    const local = s.at ? new Date(new Date(s.at).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : "";
    const isNew = !edit.id;
    return (
      <div className="absolute inset-0 overflow-y-auto px-4 pb-6">
        <Label>{isNew ? "new routine" : "edit routine"}</Label>
        <Card>
          <input className={FIELD} value={edit.name} placeholder="Name, e.g. Morning brief" onChange={(e) => set({ name: e.target.value })} />
          <div className="mx-3 h-px bg-ink/[0.06]" />
          <textarea rows={4} className={FIELD + " resize-none"} value={edit.prompt} placeholder="What should it do each time? e.g. summarise what changed in my widgets" onChange={(e) => set({ prompt: e.target.value })} />
        </Card>

        <Label>when</Label>
        <Seg value={s.type} onChange={(v) => sch({ type: v as Routine["schedule"]["type"] })} options={[["daily", "on days"], ["interval", "every…"], ["once", "once"]]} />
        <div className="mt-2"><Card>
          {s.type === "daily" && <>
            <div className="flex items-center justify-between gap-1 px-2 py-2">
              {DAYS.map((d, i) => <button key={i} type="button" aria-pressed={s.days.includes(i)} onClick={() => sch({ days: s.days.includes(i) ? s.days.filter((x) => x !== i) : [...s.days, i] })} className={"size-9 rounded-full text-[13px] font-medium transition-colors " + (s.days.includes(i) ? "bg-ink text-app" : "text-ink-secondary hover:bg-ink/[0.06]")}>{d}</button>)}
            </div>
            <div className="flex min-h-[44px] items-center gap-2 px-3"><span className="flex-1 text-[14px]">Time</span><input type="time" value={s.time} onChange={(e) => sch({ time: e.target.value })} className="h-8 rounded-full px-3 text-[13px] shadow-[inset_0_0_0_1px_rgb(29_28_26/0.07)] outline-none focus:ring-1 focus:ring-focus" /></div>
          </>}
          {s.type === "interval" && (
            <div className="flex min-h-[44px] items-center gap-2 px-3"><span className="flex-1 text-[14px]">Every</span>
              <Dropdown label="Every" value={String(s.every)} width={170} onChange={(v) => sch({ every: +v })} options={[[15, "15 minutes"], [30, "30 minutes"], [60, "hour"], [120, "2 hours"], [240, "4 hours"], [480, "8 hours"], [1440, "day"]].map(([v, l]) => ({ value: String(v), label: String(l) })).concat([15, 30, 60, 120, 240, 480, 1440].includes(s.every) ? [] : [{ value: String(s.every), label: s.every + " minutes" }])} />
            </div>
          )}
          {s.type === "once" && (
            <div className="flex min-h-[44px] items-center gap-2 px-3"><span className="flex-1 text-[14px]">When</span><input type="datetime-local" value={local} onChange={(e) => sch({ at: e.target.value ? new Date(e.target.value).toISOString() : "" })} className="h-8 rounded-full px-3 text-[13px] shadow-[inset_0_0_0_1px_rgb(29_28_26/0.07)] outline-none focus:ring-1 focus:ring-focus" /></div>
          )}
        </Card></div>

        <div className="mt-5 flex items-center gap-2">
          {!isNew && <button type="button" onClick={async () => { if (await ask({ title: `delete “${edit.name}”?`, body: "the routine stops running. its past messages stay.", ok: "delete", danger: true })) { await save(list.filter((x) => x.id !== edit.id)); setEdit(null); } }} className="press h-9 rounded-full px-3.5 text-[13px] text-danger hover:bg-danger/[0.06]">delete</button>}
          <span className="flex-1" />
          <button type="button" onClick={() => setEdit(null)} className="press h-9 rounded-full px-3.5 text-[13px] text-ink-secondary hover:bg-ink/[0.05]">cancel</button>
          <button type="button" className="press h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-app hover:brightness-90" onClick={async () => {
            if (!edit.name.trim() || !edit.prompt.trim()) return toast("Give it a name and something to do");
            if (s.type === "daily" && !s.days.length) return toast("Pick at least one day");
            await save(isNew ? [...list, edit] : list.map((r) => (r.id === edit.id ? edit : r))); setEdit(null);
          }}>save</button>
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 overflow-y-auto px-4 pb-6">
      <p className="m-0 mb-3 px-1 text-[13px] leading-[18px] text-ink-secondary">Prompts that run by themselves on a schedule{chat ? ", inside this chat" : ""}. Plane must be open (it keeps running in the tray).</p>
      <Card>
        {list.map((r) => (
          <div key={r.id} role="button" tabIndex={0} onClick={() => setEdit(withDays(r))} onKeyDown={(e) => e.key === "Enter" && setEdit(withDays(r))} className="group flex min-h-[52px] items-center gap-3 rounded-[13px] px-3 py-2 hover:bg-ink/[0.035]">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] leading-5">{r.name}</span>
              <span className="block truncate text-[12px] leading-4 text-ink-secondary">{describe(r)} · {status(r)}</span>
            </span>
            <button type="button" title="Run now" aria-label={"Run " + r.name + " now"} onClick={async (e) => { e.stopPropagation(); const x = await api<{ chat?: string; error?: string }>(`/api/routines/${r.id}/run`, "POST"); if (x.error) return toast(x.error); toast("Started"); if (x.chat && x.chat !== chat) onOpenChat?.(x.chat); }} className="grid size-7 flex-none place-items-center rounded-full text-ink-tertiary opacity-0 transition-opacity group-hover:opacity-100 hover:bg-ink/[0.06] hover:text-ink">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z" /></svg>
            </button>
            <Switch on={r.enabled} onChange={() => save(list.map((x) => (x.id === r.id ? { ...x, enabled: !x.enabled } : x)))} label={"Run " + r.name} />
          </div>
        ))}
        <button type="button" onClick={() => setEdit({ ...blank(), chat: chat || "" })} className="flex min-h-[44px] items-center gap-2 rounded-[13px] px-3 text-left text-[14px] text-ink-secondary hover:bg-ink/[0.035] hover:text-ink"><Icon name="plus" size={14} />{list.length ? "add a routine" : "add a routine, e.g. every weekday at 8, tidy my widgets"}</button>
      </Card>
    </div>
  );
}
