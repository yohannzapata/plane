// A mod = a module whose default export receives the host API. No index.html needed.
export default function (plane) {
  plane.addButton({
    icon: '▦', title: 'Tidy: arrange widgets in a grid',
    onClick() {
      const items = plane.board().items; if (!items.length) return;
      const gap = 40, rowW = 2600; let x = 0, y = 0, rowH = 0;
      for (const it of items) {
        if (x + it.w > rowW) { x = 0; y += rowH + gap; rowH = 0; }
        plane.update(it.id, { x, y }); x += it.w + gap; rowH = Math.max(rowH, it.h);
      }
      plane.fit();
    },
  });
}
