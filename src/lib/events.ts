// One shared EventSource for the whole app (the server pushes AI progress, catalog and board changes).
type Fn = (ev: any) => void;
const subs = new Set<Fn>();
let es: EventSource | null = null;
function connect() {
  es = new EventSource("/api/events");
  es.onmessage = (m) => { let ev: unknown; try { ev = JSON.parse(m.data); } catch { return; } subs.forEach((f) => f(ev)); };
  es.onerror = () => { es?.close(); setTimeout(connect, 1500); };
}
export function subscribe(fn: Fn) { if (!es) connect(); subs.add(fn); return () => { subs.delete(fn); }; }
