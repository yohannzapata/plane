import { useEffect, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { ask } from "../lib/confirm";
import { subscribe } from "../lib/events";
import { toast } from "../lib/toast";
import type { Routine } from "../types";
import { Icon } from "./Icon";
import { Mascot } from "./Mascot";
import { Md } from "./Md";
import { Dropdown } from "./Dropdown";
import { LimitRow, usePlanUsage } from "./PlanUsage";
import { LANGS, getVoice, setVoice, speak, voices } from "../lib/voice";
import { MemoryPane } from "./MemoryPane";
import { ModelPicker, modelName } from "./ModelPicker";
import { RoutinesPane } from "./RoutinesPane";

type Tab = "details" | "canvas" | "advanced";
type Sub = null | "memory" | "routines" | "instructions" | "file" | "skills" | "voice";
interface ChatInfo { title: string; model: string; backup: string; instructions: string; widgets: string[]; skills: string[] }
interface FileInfo { path: string; name: string; size: number; mtime: number }
type Usage = { week: { runs: number; cost: number }; all: { runs: number; cost: number }; everyone: { runs: number; cost: number } };
const ago = (t: number) => { const s = (Date.now() - t) / 1000; return s < 3600 ? Math.max(1, Math.round(s / 60)) + "m" : s < 86400 ? Math.round(s / 3600) + "h" : Math.round(s / 86400) + "d"; };
const kb = (n: number) => (n < 1024 ? n + " B" : (n / 1024).toFixed(1) + " KB");
const kindOf = (p: string) => (/\.(md|markdown|txt)$/i.test(p) ? "Document" : /\.(csv|tsv)$/i.test(p) ? "Sheet" : /\.html?$/i.test(p) ? "Page" : /\.json$/i.test(p) ? "Data" : "Code");

// the profile's vocabulary: a quiet label, then a rounded card of rows
const Label = ({ children }: { children: ReactNode }) => <div className="mt-5 mb-1.5 px-1 text-[13px] leading-[18px] text-ink/[0.68] first:mt-0">{children}</div>;
const Card = ({ children }: { children: ReactNode }) => <div className="flex flex-col gap-px rounded-[18px] bg-card p-1">{children}</div>;
const Row = ({ title, value, onClick, danger, children }: { title: ReactNode; value?: ReactNode; onClick?(): void; danger?: boolean; children?: ReactNode }) => {
  const inner = <><span className={"min-w-0 flex-1 truncate text-[14px] leading-5 " + (danger ? "text-danger" : "")}>{title}</span>{value !== undefined && <span className="truncate text-[13px] text-ink-secondary">{value}</span>}{children}{onClick && !danger && !children && <Icon name="chev" size={13} className="flex-none text-ink-tertiary" />}</>;
  const cls = "flex min-h-[38px] w-full items-center gap-2 rounded-[13px] px-3 py-1.5 text-left";
  return onClick ? <button type="button" onClick={onClick} className={cls + (danger ? " hover:bg-danger/[0.06]" : " hover:bg-ink/[0.035]")}>{inner}</button> : <div className={cls}>{inner}</div>;
};
const Switch = ({ on, onChange, label }: { on: boolean; onChange(v: boolean): void; label: string }) => (
  <button role="switch" aria-checked={on} aria-label={label} onClick={(e) => { e.stopPropagation(); onChange(!on); }} className={"relative h-[22px] w-10 flex-none rounded-full transition-colors " + (on ? "bg-ink" : "bg-ink/[0.14]")}><i className={"absolute top-[3px] size-4 rounded-full bg-app shadow transition-all " + (on ? "left-[21px]" : "left-[3px]")} /></button>
);
const describe = (r: Routine) => {
  if (!r.enabled) return "paused";
  const s = r.schedule; if (s.type === "interval") return "every " + (s.every % 60 === 0 ? s.every / 60 + " h" : s.every + " min");
  if (s.type === "once") return "once";
  const d = s.days; return (d.length === 0 || d.length === 7 ? "every day" : d.length === 5 && !d.includes(0) && !d.includes(6) ? "every weekday" : "some days") + " at " + s.time;
};

/** A chat's profile, laid out as: its character and name, details (routines, model, usage) and advanced. */
export function ChatProfile({ id, busy, onBack, onDeleted, onTitle, onSettings }: { id: string; busy: boolean; onBack(): void; onDeleted(): void; onTitle(): void; onSettings(tab: string): void }) {
  const [tab, setTab] = useState<Tab>("details"), [sub, setSub] = useState<Sub>(null);
  const [chat, setChat] = useState<ChatInfo | null>(null), [routines, setRoutines] = useState<Routine[]>([]), [notes, setNotes] = useState(0), [usage, setUsage] = useState<Usage | null>(null), [files, setFiles] = useState<FileInfo[]>([]), [file, setFile] = useState<FileInfo | null>(null), [widgets, setWidgets] = useState<{ id: string; name: string; icon: string }[]>([]);
  const load = () => { api<ChatInfo>("/api/chats/" + id).then(setChat); api<{ notes: string[] }>(`/api/chats/${id}/memory`).then((r) => setNotes(r.notes?.length || 0)); api<Usage>(`/api/chats/${id}/usage`).then(setUsage); api<FileInfo[]>(`/api/chats/${id}/files`).then((r) => setFiles(Array.isArray(r) ? r : [])); api<{ id: string; name: string; icon: string }[]>("/api/widgets").then((r) => setWidgets(Array.isArray(r) ? r : [])); };
  const loadRoutines = () => api<Routine[]>("/api/routines").then(setRoutines);
  useEffect(() => { load(); loadRoutines(); setSub(null); return subscribe((ev) => { if (ev.type === "routines") loadRoutines(); }); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = routines.filter((r) => r.chat === id);
  const toggle = async (r: Routine) => setRoutines(await api<Routine[]>("/api/routines", "PUT", routines.map((x) => (x.id === r.id ? { ...x, enabled: !x.enabled } : x))));
  const pickModel = async (model: string, everywhere: boolean) => {
    if (everywhere) { await api("/api/settings", "PUT", { model }); await api("/api/chats/" + id, "PUT", { model: "" }); toast(`Every chat now uses ${modelName(model)}`); setChat((c) => c && { ...c, model: "" }); return; }
    const r = await api<{ error?: string }>("/api/chats/" + id, "PUT", { model }); if (r.error) return toast(r.error); setChat((c) => c && { ...c, model });
  };
  const rename = async (t: string) => { if (t && chat && t !== chat.title) { await api("/api/chats/" + id, "PUT", { title: t }); setChat({ ...chat, title: t }); onTitle(); } };
  const share = async () => {
    const c = await api<{ title: string; messages: { role: string; text: string }[] }>("/api/chats/" + id);
    const md = `# ${c.title}\n\n` + c.messages.filter((m) => m.role === "user" || m.role === "assistant").map((m) => `**${m.role === "user" ? "You" : "Claude"}:** ${m.text}`).join("\n\n");
    Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([md], { type: "text/markdown" })), download: (c.title || "chat").replace(/[^\w -]+/g, "").trim() + ".md" }).click();
  };
  const clear = async () => {
    if (!(await ask({ title: "clear this conversation?", body: "its messages are removed and Claude starts fresh. its memory, routines and model stay.", ok: "clear", danger: true }))) return;
    const r = await api<{ error?: string }>(`/api/chats/${id}/clear`, "POST"); if (r.error) return toast(r.error); toast("Conversation cleared"); onBack();
  };
  const del = async () => {
    if (!(await ask({ title: `delete “${chat?.title}”?`, body: "the chat, its memory and its routines are removed. this cannot be undone.", ok: "delete", danger: true }))) return;
    const r = await api<{ error?: string }>("/api/chats/" + id, "DELETE"); if (r.error) return toast(r.error); onDeleted();
  };
  const money = (n: number) => "$" + n.toFixed(n < 1 ? 3 : 2);
  // this chat's part of everything Plane did this week (by cost when known, otherwise by asks)
  const pct = (u: Usage) => { const a = u.everyone.cost ? u.week.cost / u.everyone.cost : u.everyone.runs ? u.week.runs / u.everyone.runs : 0; return Math.round(a * 100); };
  const myWidgets = (chat?.widgets || []).map((w) => widgets.find((x) => x.id === w) || { id: w, name: w, icon: "▫" });
  const round = "grid size-9 place-items-center rounded-full text-ink-secondary shadow-[inset_0_0_0_1px_rgb(29_28_26/0.08)] hover:bg-ink/[0.05] hover:text-ink";

  return (
    <div className="flex min-h-0 flex-1 flex-col animate-fade-in">
      <div className="flex h-14 flex-none items-center gap-2 px-3">
        {sub ? <button onClick={() => { setSub(null); setFile(null); load(); }} className="flex h-8 items-center gap-1 rounded-full pr-3 pl-2 text-[13px] text-ink-secondary hover:bg-ink/[0.05] hover:text-ink"><Icon name="chev" size={13} className="rotate-180" />{tab}</button> : <span />}
        <span className="flex-1" />
        <button onClick={share} title="Save this conversation as a file" aria-label="Share" className={round}><Icon name="download" size={15} /></button>
        <button onClick={onBack} title="Back to the chat" aria-label="Close" className={round}><Icon name="x" size={15} /></button>
      </div>

      {!sub && (
        <div className="flex flex-none flex-col items-center px-5 pb-4">
          <Mascot size={72} busy={busy} seed={id} />
          <div className="mt-2 max-w-full truncate text-[17px] font-medium tracking-tight">{chat?.title}</div>
          <div className="mt-3 flex gap-0.5">{(["details", "canvas", "advanced"] as Tab[]).map((t) => <button key={t} onClick={() => setTab(t)} className={"h-[28px] rounded-full px-3 text-[13px] " + (tab === t ? "bg-ink/[0.06] text-ink" : "text-ink-secondary hover:text-ink")}>{t}</button>)}</div>
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {!sub && tab === "details" && (
          <div className="absolute inset-0 overflow-y-auto px-4 pb-6">
            <Label>routines</Label>
            <Card>
              {mine.map((r) => <Row key={r.id} title={<span className="block"><span className="block truncate">{r.name}</span><span className="block text-[12px] leading-4 text-ink-secondary">{describe(r)}</span></span>}><Switch on={r.enabled} onChange={() => toggle(r)} label={"Run " + r.name} /></Row>)}
              <Row title={<span className="flex items-center gap-2 text-ink-secondary"><Icon name="plus" size={14} />{mine.length ? "add a routine" : "add a routine: something this chat does on a schedule"}</span>} onClick={() => setSub("routines")} />
            </Card>
            <div className="mt-3"><Card>
              <Row title="Model"><ModelPicker value={chat?.model ?? ""} owner={chat?.title || "this chat"} onPick={pickModel} /></Row>
              <Row title={<span className="block"><span className="block">Backup</span><span className="block text-[12px] leading-4 text-ink-secondary">takes over if the model fails</span></span>}><ModelPicker backup value={chat?.backup ?? ""} owner={chat?.title || "this chat"} onPick={async (m) => { const r = await api<{ error?: string }>("/api/chats/" + id, "PUT", { backup: m }); if (r.error) return toast(r.error); setChat((x) => x && { ...x, backup: m }); }} /></Row>
              <PlanRow model={chat?.model ?? ""} />
            </Card></div>
          </div>
        )}

        {!sub && tab === "canvas" && (
          <div className="absolute inset-0 overflow-y-auto px-4 pb-6">
            <Label>widgets this chat built</Label>
            <Card>
              {myWidgets.map((w) => (
                <Row key={w.id} title={<span className="flex items-center gap-2.5"><span className="grid size-7 flex-none place-items-center rounded-[9px] bg-app text-[13px] grayscale">{w.icon}</span><span className="truncate">{w.name}</span></span>}>
                  <button onClick={() => dispatchEvent(new CustomEvent("plane-find", { detail: w.id }))} className="press h-7 flex-none rounded-full px-2.5 text-[12px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink">find</button>
                  <button onClick={() => dispatchEvent(new CustomEvent("plane-place", { detail: w.id }))} className="press h-7 flex-none rounded-full bg-ink/[0.06] px-2.5 text-[12px] font-medium hover:bg-ink/10">add another</button>
                </Row>
              ))}
              {!myWidgets.length && <Row title={<span className="block text-ink-secondary">Nothing yet. Ask this chat for a widget and it shows up here, placed on the canvas.</span>} />}
            </Card>
            <div className="mt-3 overflow-hidden rounded-[22px] bg-[#2f3b44] p-5 text-white">
              <div className="flex items-end justify-center gap-6 pb-3"><Mascot size={40} seed={id} busy={busy} /></div>
              <div className="text-[15px] font-medium">Build on the canvas</div>
              <div className="mt-1 text-[13px] leading-[18px] text-white/70">{chat?.title || "This chat"} can make widgets, whole apps and changes to Plane itself. Describe what you want and it appears here.</div>
              <button onClick={onBack} className="press mt-4 h-10 w-full rounded-full bg-white/95 text-[14px] font-medium text-[#1d1c1a] hover:bg-white">ask for a widget</button>
            </div>
          </div>
        )}

        {!sub && tab === "advanced" && (
          <div className="absolute inset-0 overflow-y-auto px-4 pb-6">
            {files.length > 0 && <><Label>files</Label>
              <Card>{files.map((f) => (
                <button key={f.path} type="button" onClick={() => { setFile(f); setSub("file"); }} className="flex w-full items-center gap-3 rounded-[13px] px-2 py-2 text-left hover:bg-ink/[0.035]">
                  <span className={"grid size-9 flex-none place-items-center rounded-[10px] text-[10px] font-bold " + (kindOf(f.path) === "Sheet" ? "bg-[#1f9d63] text-white" : "bg-app text-ink-tertiary shadow-[inset_0_0_0_1px_rgb(29_28_26/0.06)]")}>{kindOf(f.path) === "Sheet" ? "XLS" : <Icon name="note" size={15} />}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[14px] leading-5">{f.name}</span><span className="block truncate text-[12px] leading-4 text-ink-secondary">{kindOf(f.path)} · {kb(f.size)} · {ago(f.mtime)}</span></span>
                </button>
              ))}</Card></>}
            <VoiceCard id={id} />
            <Label>this chat</Label>
            <Card>
              <Row title="Name"><input key={chat?.title} defaultValue={chat?.title ?? ""} onBlur={(e) => rename(e.target.value.trim())} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} aria-label="Chat name" className="w-[55%] rounded-lg bg-transparent px-1.5 py-0.5 text-right text-[13px] text-ink-secondary outline-none hover:bg-ink/[0.04] focus:bg-app focus:text-ink" /></Row>
              <Row title="Instructions" value={chat?.instructions ? "set" : "none"} onClick={() => setSub("instructions")} />
              <Row title="Skills" value={chat?.skills?.length ? `${chat.skills.length} on` : "none on"} onClick={() => setSub("skills")} />
              <Row title="What it remembers" value={notes === 1 ? "1 note" : `${notes} notes`} onClick={() => setSub("memory")} />
              <Row title="Routines" value={mine.length ? `${mine.length}` : "none"} onClick={() => setSub("routines")} />
            </Card>
            <Label>access</Label>
            <Card>
              <Row title="Tools" value="connected apps" onClick={() => onSettings("apps")} />
              <Row title="Permissions" onClick={() => onSettings("permissions")} />
              <Row title="Working folder" value="this Plane project" />
              <Row title="Backup AI" value={chat?.backup ? modelName(chat.backup) : "none"} onClick={() => setTab("details")} />
            </Card>
            <Label>actions</Label>
            <Card>
              <Row title="Save as a file" onClick={share} />
              <Row title="Clear the conversation…" onClick={clear} danger />
              <Row title="Delete this chat…" onClick={del} danger />
            </Card>
          </div>
        )}

        {sub === "memory" && <div className="absolute inset-0"><p className="m-0 px-[18px] pb-2 text-[13px] leading-[18px] text-ink-secondary">What this chat remembers. Only it reads these; tell it “remember…” and it adds one.</p><div className="absolute inset-x-0 top-12 bottom-0"><MemoryPane key={id} endpoint={`/api/chats/${id}/memory`} /></div></div>}
        {sub === "routines" && <RoutinesPane key={id} chat={id} />}
        {sub === "skills" && <Skills id={id} on={chat?.skills || []} onChange={(skills) => setChat((x) => x && { ...x, skills })} />}
        {sub === "file" && file && <FileView f={file} onSaved={load} />}
        {sub === "instructions" && <Instructions id={id} value={chat?.instructions ?? ""} onSaved={(v) => setChat((c) => c && { ...c, instructions: v })} />}
      </div>
    </div>
  );
}

function Instructions({ id, value, onSaved }: { id: string; value: string; onSaved(v: string): void }) {
  const [text, setText] = useState(value), dirty = text.trim() !== value;
  const save = async () => { await api("/api/chats/" + id, "PUT", { instructions: text }); onSaved(text.trim()); toast("Saved"); };
  return (
    <div className="absolute inset-0 overflow-y-auto px-4 pb-6">
      <p className="m-0 mb-3 px-1 text-[13px] leading-[18px] text-ink-secondary">Standing instructions Claude follows in every message of this chat, like a role. For example: “you build small dashboards; keep them dark and minimal”.</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} maxLength={2000} placeholder="None yet" className="w-full resize-none rounded-[16px] bg-card px-3.5 py-3 text-[14px] leading-5 outline-none placeholder:text-ink-tertiary focus:ring-1 focus:ring-focus" />
      <div className="mt-2 flex justify-end"><button disabled={!dirty} onClick={save} className="h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-app hover:brightness-90 disabled:opacity-30">save</button></div>
    </div>
  );
}

/** A file this chat made, shown as a file view: what it is, then the content; Edit switches to a plain editor. */
function FileView({ f, onSaved }: { f: FileInfo; onSaved(): void }) {
  const [text, setText] = useState<string | null>(null), [edit, setEdit] = useState(false), [draft, setDraft] = useState(""), [err, setErr] = useState("");
  useEffect(() => { api<{ text?: string; error?: string }>("/api/file?path=" + encodeURIComponent(f.path)).then((r) => (r.error ? setErr(r.error) : setText(r.text ?? ""))); }, [f.path]);
  const save = async () => { const r = await api<{ error?: string }>("/api/file", "PUT", { path: f.path, text: draft }); if (r.error) return toast(r.error); setText(draft); setEdit(false); toast("Saved"); onSaved(); };
  const md = /\.(md|markdown|txt)$/i.test(f.path);
  return (
    <div className="absolute inset-0 flex flex-col px-4 pb-4">
      <div className="flex flex-none items-start gap-3 pb-3">
        <span className="grid size-10 flex-none place-items-center rounded-[11px] bg-card text-ink-tertiary"><Icon name="note" size={17} /></span>
        <div className="min-w-0 flex-1"><div className="truncate text-[16px] leading-6 font-medium">{f.name}</div><div className="truncate text-[12px] text-ink-secondary">{kindOf(f.path)} · {kb(f.size)} · {f.path}</div></div>
        {edit
          ? <><button onClick={() => setEdit(false)} className="press h-8 rounded-full px-3 text-[13px] text-ink-secondary hover:bg-ink/[0.05]">cancel</button><button onClick={save} className="press h-8 rounded-full bg-ink px-3.5 text-[13px] font-medium text-app">save</button></>
          : <button disabled={text === null} onClick={() => { setDraft(text || ""); setEdit(true); }} className="press flex h-8 items-center gap-1.5 rounded-full bg-ink/[0.06] px-3 text-[13px] font-medium hover:bg-ink/10 disabled:opacity-40"><Icon name="pencil" size={13} />edit</button>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto rounded-[16px] bg-card">
        {err ? <div className="p-4 text-[13px] text-danger">{err}</div>
          : text === null ? <div className="p-4 text-[13px] text-ink-tertiary">…</div>
          : edit ? <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} className="block h-full min-h-full w-full resize-none bg-transparent p-4 font-mono text-[12.5px] leading-5 outline-none" />
          : md ? <div className="selectable p-4 text-[14px] leading-6 [&_h1]:text-[17px] [&_h1]:font-semibold [&_h2]:text-[15px] [&_h2]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5"><Md text={text} /></div>
          : <pre className="selectable m-0 p-4 font-mono text-[12px] leading-5 whitespace-pre-wrap break-words">{text}</pre>}
      </div>
    </div>
  );
}

interface Skill { id: string; name: string; desc: string; text: string }
/** Skills: instructions you write once and switch on for any chat. Switched-on skills go with every message. */
function Skills({ id, on, onChange }: { id: string; on: string[]; onChange(s: string[]): void }) {
  const [list, setList] = useState<Skill[]>([]), [edit, setEdit] = useState<Skill | null>(null);
  useEffect(() => { api<Skill[]>("/api/skills").then((r) => setList(Array.isArray(r) ? r : [])); return subscribe((ev) => { if (ev.type === "skills") api<Skill[]>("/api/skills").then(setList); }); }, []);
  const setOn = async (sid: string, v: boolean) => { const next = v ? [...new Set([...on, sid])] : on.filter((x) => x !== sid); const r = await api<{ error?: string }>("/api/chats/" + id, "PUT", { skills: next }); if (r.error) return toast(r.error); onChange(next); };
  const saveAll = async (next: Skill[]) => setList(await api<Skill[]>("/api/skills", "PUT", next));
  if (edit) {
    const isNew = !list.some((k) => k.id === edit.id);
    return (
      <div className="absolute inset-0 overflow-y-auto px-4 pb-6">
        <Label>{isNew ? "new skill" : "edit skill"}</Label>
        <div className="flex flex-col gap-2">
          <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Name, e.g. Dark minimal widgets" className="h-10 rounded-[14px] bg-card px-3.5 text-[14px] outline-none placeholder:text-ink-tertiary focus:ring-1 focus:ring-focus" />
          <input value={edit.desc} onChange={(e) => setEdit({ ...edit, desc: e.target.value })} placeholder="One line on what it's for (optional)" className="h-10 rounded-[14px] bg-card px-3.5 text-[14px] outline-none placeholder:text-ink-tertiary focus:ring-1 focus:ring-focus" />
          <textarea value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} rows={9} placeholder="What the AI should do when this skill applies. Steps, rules, examples…" className="resize-none rounded-[16px] bg-card px-3.5 py-3 text-[14px] leading-5 outline-none placeholder:text-ink-tertiary focus:ring-1 focus:ring-focus" />
          <div className="flex justify-end gap-2">
            {!isNew && <button onClick={async () => { if (!(await ask({ title: `delete “${edit.name}”?`, body: "it is switched off in every chat that uses it.", ok: "delete", danger: true }))) return; await saveAll(list.filter((k) => k.id !== edit.id)); setEdit(null); }} className="press mr-auto h-9 rounded-full px-3.5 text-[13px] text-danger hover:bg-danger/[0.06]">delete</button>}
            <button onClick={() => setEdit(null)} className="press h-9 rounded-full px-3.5 text-[13px] text-ink-secondary hover:bg-ink/[0.05]">cancel</button>
            <button disabled={!edit.name.trim() || !edit.text.trim()} onClick={async () => { const saved = await api<Skill[]>("/api/skills", "PUT", isNew ? [...list, { ...edit, id: "" }] : list.map((k) => (k.id === edit.id ? edit : k))); setList(saved); if (isNew) { const made = saved.find((k) => !list.some((o) => o.id === k.id)); if (made) await setOn(made.id, true); } setEdit(null); }} className="press h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-app disabled:opacity-30">save</button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="absolute inset-0 overflow-y-auto px-4 pb-6">
      <p className="m-0 mb-3 px-1 text-[13px] leading-[18px] text-ink-secondary">Reusable instructions. Switch one on and this chat follows it in every message; any chat can use the same skill.</p>
      <Card>
        {list.map((k) => (
          <Row key={k.id} title={<button type="button" onClick={() => setEdit(k)} className="block w-full text-left"><span className="block truncate">{k.name}</span>{k.desc && <span className="block truncate text-[12px] leading-4 text-ink-secondary">{k.desc}</span>}</button>}>
            <Switch on={on.includes(k.id)} onChange={(v) => setOn(k.id, v)} label={"Use " + k.name} />
          </Row>
        ))}
        <Row title={<span className="flex items-center gap-2 text-ink-secondary"><Icon name="plus" size={14} />new skill</span>} onClick={() => setEdit({ id: "", name: "", desc: "", text: "" })} />
      </Card>
    </div>
  );
}

/** Voice chat settings for this chat, as a card: which voice reads replies, how fast, in what language. */
function VoiceCard({ id }: { id: string }) {
  const [v, setV] = useState(getVoice(id)), [list, setList] = useState(voices());
  useEffect(() => { setV(getVoice(id)); const f = () => setList(voices()); f(); if (typeof speechSynthesis !== "undefined") speechSynthesis.addEventListener("voiceschanged", f); return () => { if (typeof speechSynthesis !== "undefined") speechSynthesis.removeEventListener("voiceschanged", f); }; }, [id]);
  const set = (p: Partial<typeof v>) => setV(setVoice(id, p));
  const shown = list.filter((x) => !v.lang || x.lang.startsWith(v.lang.split("-")[0]));
  return (
    <>
      <Label>voice chat</Label>
      <Card>
        <Row title="Voice"><Dropdown label="Voice" value={v.voice} width={240} onChange={(x) => { set({ voice: x }); setTimeout(() => speak("Hi, this is how I sound.", id), 50); }}
          options={[{ value: "", label: "Default", hint: "this computer's usual voice" }, ...shown.map((x) => ({ value: x.voiceURI, label: x.name.replace(/^Microsoft /, "").replace(/ - .*$/, "").replace(/ Desktop$/, ""), hint: x.lang }))]} /></Row>
        <Row title="Speed"><Dropdown label="Speed" value={String(v.rate)} width={140} onChange={(x) => set({ rate: +x })} options={[0.75, 1, 1.25, 1.5, 2].map((r) => ({ value: String(r), label: r + "x" }))} /></Row>
        <Row title="Language"><Dropdown label="Language" value={v.lang} width={210} onChange={(x) => set({ lang: x })} options={LANGS.map(([code, name]) => ({ value: code, label: name }))} /></Row>
        <Row title={<span className="block"><span className="block">Read replies aloud</span><span className="block text-[12px] leading-4 text-ink-secondary">voice mode always does</span></span>}><Switch on={v.speak} onChange={(on) => set({ speak: on })} label="Read replies aloud" /></Row>
      </Card>
    </>
  );
}

/** Usage on the profile: the plan limit of the AI this chat runs on (weekly first), with when it resets. */
function PlanRow({ model }: { model: string }) {
  const { data } = usePlanUsage();
  const p = data?.find((x) => x.id === (model.startsWith("codex") ? "codex" : "claude"));
  const w = p?.windows?.find((x) => x.label === "Weekly") || p?.windows?.[0];
  if (!data) return <div className="px-3 py-2.5 text-[13px] text-ink-tertiary">Usage…</div>;
  if (model.startsWith("gemini")) return <div className="flex min-h-[38px] items-center px-3 text-[14px]"><span className="flex-1">Usage</span><span className="text-[13px] text-ink-secondary">not reported by Gemini</span></div>;
  if (!p || p.state !== "ok" || !w) return <div className="px-3 py-2"><div className="text-[14px] leading-5">Usage</div><div className="text-[12px] leading-4 text-ink-secondary">{p?.note || "not available"}</div></div>;
  return <LimitRow w={{ ...w, label: "Usage" }} />;
}
