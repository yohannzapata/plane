import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { Icon } from "./Icon";

/** Notes Claude keeps, as cards. `endpoint` picks whose: the shared "about you" notes, or one chat's own. */
export function MemoryPane({ endpoint = "/api/memory" }: { endpoint?: string }) {
  const [notes, setNotes] = useState<string[]>([]), [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState(""), [editing, setEditing] = useState<number | null>(null);
  useEffect(() => { api<{ notes: string[] }>(endpoint).then((r) => { setNotes(r.notes || []); setLoaded(true); }); }, [endpoint]);
  const save = async (n: string[]) => setNotes((await api<{ notes: string[] }>(endpoint, "PUT", { notes: n })).notes || []);
  const add = () => { const t = draft.trim(); if (!t) return; save([...notes, t]); setDraft(""); };
  return (
    <div className="absolute inset-0 overflow-y-auto px-4 pb-6">
      <div className="flex flex-col gap-px rounded-[18px] bg-card p-1">
        {notes.map((n, i) => editing === i ? (
          <textarea key={i} autoFocus defaultValue={n} rows={2}
            onBlur={(e) => { const v = e.target.value.trim(); setEditing(null); if (v !== n) save(v ? notes.map((x, j) => (j === i ? v : x)) : notes.filter((_, j) => j !== i)); }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } if (e.key === "Escape") setEditing(null); }}
            className="w-full resize-none rounded-[13px] bg-app px-3 py-2.5 text-[14px] leading-5 outline-none ring-1 ring-focus [field-sizing:content]" />
        ) : (
          <div key={i} className="group flex min-h-[44px] items-start gap-2 rounded-[13px] px-3 py-2.5 hover:bg-ink/[0.035]">
            <span className="mt-[7px] size-1.5 flex-none rounded-full bg-ink/25" />
            <button type="button" onClick={() => setEditing(i)} className="selectable min-w-0 flex-1 text-left text-[14px] leading-5" title="Click to edit">{n}</button>
            <button type="button" title="Forget this" aria-label="Forget this" onClick={() => save(notes.filter((_, j) => j !== i))} className="-my-0.5 grid size-7 flex-none place-items-center rounded-full text-ink-tertiary opacity-0 transition-opacity group-hover:opacity-100 hover:bg-danger/[0.08] hover:text-danger"><Icon name="x" size={13} /></button>
          </div>
        ))}
        <div className="flex min-h-[44px] items-center gap-2 rounded-[13px] px-3">
          <Icon name="plus" size={14} className="flex-none text-ink-tertiary" />
          <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} onBlur={add}
            placeholder={loaded && !notes.length ? "Nothing yet. Add a note, or say “remember that I like…”" : "add a note"} className="min-w-0 flex-1 bg-transparent py-2 text-[14px] outline-none placeholder:text-ink-tertiary" />
        </div>
      </div>
    </div>
  );
}
