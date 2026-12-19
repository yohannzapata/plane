import { center, dist, pt, rotate } from "./geometry";
import { NOTE, NOTE_GAP, type NoteShape, uid } from "./model";
import type { Store } from "./store";

export type Dir = "right" | "left" | "down" | "up";

/** Where the next note goes: beside this one, the same gap away, turned the same way. Returns its top-left corner. */
export function noteSpot(s: NoteShape, dir: Dir) {
  const off = dir === "right" ? pt(s.w / 2 + NOTE_GAP + NOTE / 2, 0) : dir === "left" ? pt(-(s.w / 2 + NOTE_GAP + NOTE / 2), 0)
    : dir === "down" ? pt(0, s.h / 2 + NOTE_GAP + NOTE / 2) : pt(0, -(s.h / 2 + NOTE_GAP + NOTE / 2));
  const c = center(s), at = rotate(pt(c.x + off.x, c.y + off.y), s.rot, c);
  return pt(at.x - NOTE / 2, at.y - NOTE / 2);
}

/**
 * Make the note next to this one (same colour, size and font) and select it, or pick the one already there.
 * Call inside store.begin() so it undoes with what follows.
 */
export function nextNote(store: Store, s: NoteShape, dir: Dir): string {
  const at = noteSpot(s, dir);
  const there = store.list().find((n) => n.type === "note" && n.id !== s.id && dist(pt(n.x, n.y), at) < 30);
  if (there) { store.select([there.id]); return there.id; }
  const id = uid();
  store.put({ id, type: "note", x: at.x, y: at.y, w: NOTE, h: NOTE, rot: s.rot, z: store.topZ() + 1, opacity: s.opacity, text: "", color: s.color, size: s.size, font: s.font, align: s.align });
  store.select([id]);
  return id;
}
