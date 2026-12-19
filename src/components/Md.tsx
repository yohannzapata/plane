import { Fragment, type ReactNode } from "react";
// A small, safe markdown renderer (no HTML injection): fences, headings, lists, tables, bold/italic/inline code.
function inline(t: string): ReactNode[] {
  const out: ReactNode[] = []; const re = /`([^`]+)`|\*\*([^*]+)\*\*|(^|[^*])\*([^*\n]+)\*/g; let last = 0, m: RegExpExecArray | null, k = 0;
  while ((m = re.exec(t))) {
    if (m.index > last) out.push(t.slice(last, m.index));
    if (m[1] !== undefined) out.push(<code key={k++}>{m[1]}</code>);
    else if (m[2] !== undefined) out.push(<b key={k++}>{m[2]}</b>);
    else { if (m[3]) out.push(m[3]); out.push(<i key={k++}>{m[4]}</i>); }
    last = m.index + m[0].length;
  }
  if (last < t.length) out.push(t.slice(last)); return out;
}
const LI = /^\s*([-*]|\d+\.)\s+/, TR = /^\s*\|.*\|\s*$/, SEP = /^\s*\|[\s:|-]+\|\s*$/;
const cells = (r: string) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
export function Md({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  text.split("```").forEach((part, i) => {
    if (i % 2) { blocks.push(<pre key={`c${i}`}><code>{part.replace(/^[^\n]*\n/, "").replace(/\n$/, "")}</code></pre>); return; }
    const L = part.split("\n"); let k = 0;
    while (k < L.length) {
      const l = L[k]; let m: RegExpMatchArray | null;
      if (!l.trim()) { k++; continue; }
      if ((m = l.match(/^#{1,3}\s+(.*)/))) { blocks.push(<h3 key={`${i}h${k}`}>{inline(m[1])}</h3>); k++; continue; }
      if (TR.test(l) && k + 1 < L.length && SEP.test(L[k + 1])) {
        const head = cells(l), rows: string[][] = []; const at = k; k += 2;
        while (k < L.length && TR.test(L[k])) rows.push(cells(L[k++]));
        blocks.push(<table key={`${i}t${at}`}><thead><tr>{head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead><tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, b) => <td key={b}>{inline(c)}</td>)}</tr>)}</tbody></table>); continue;
      }
      if (LI.test(l)) {
        const ord = /^\s*\d+\./.test(l), items: string[] = [], at = k;
        while (k < L.length && LI.test(L[k])) items.push(L[k++].replace(LI, ""));
        const li = items.map((t, j) => <li key={j}>{inline(t)}</li>);
        blocks.push(ord ? <ol key={`${i}o${at}`}>{li}</ol> : <ul key={`${i}u${at}`}>{li}</ul>); continue;
      }
      const para: string[] = [], at = k;
      while (k < L.length && L[k].trim() && !(/^#{1,3}\s/.test(L[k]) || LI.test(L[k]) || TR.test(L[k]))) para.push(L[k++]);
      if (!para.length) para.push(L[k++]);
      blocks.push(<p key={`${i}p${at}`}>{para.map((t, j) => <Fragment key={j}>{j > 0 && <br />}{inline(t)}</Fragment>)}</p>);
    }
  });
  return <div className="prose-chat">{blocks}</div>;
}
