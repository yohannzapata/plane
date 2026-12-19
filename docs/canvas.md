# The canvas

Plane's canvas is its own engine (`src/board/`): an endless page you pan and zoom, holding drawings, shapes, arrows,
text, sticky notes, pictures, videos and widgets. Everything you do can be undone.

![The canvas](images/canvas.png)

## Moving around

- **Pan:** drag with the hand tool (<kbd>H</kbd>), hold <kbd>Space</kbd> and drag, drag with the middle mouse button,
  or scroll with two fingers.
- **Zoom:** <kbd>Ctrl</kbd> + scroll or pinch; <kbd>Ctrl</kbd> <kbd>+</kbd> / <kbd>Ctrl</kbd> <kbd>-</kbd>.
- <kbd>Shift</kbd> <kbd>1</kbd> zooms to fit everything, <kbd>Shift</kbd> <kbd>2</kbd> to the selection,
  <kbd>Shift</kbd> <kbd>0</kbd> (or <kbd>Ctrl</kbd> <kbd>0</kbd>) back to 100%.

## Tools

The toolbar on the left, or one key each:

| Key | Tool |
|---|---|
| <kbd>V</kbd> | Select, move, resize and rotate |
| <kbd>H</kbd> | Hand (pan) |
| <kbd>D</kbd> (or <kbd>B</kbd>, <kbd>P</kbd>) | Pen. Pressure-sensitive with a pen. <kbd>Shift</kbd> <kbd>D</kbd> is the highlighter. |
| <kbd>E</kbd> | Eraser (it never erases widgets; select one and press <kbd>Delete</kbd>) |
| <kbd>A</kbd> | Arrow. Its ends stick to the shapes they touch and follow them. |
| <kbd>L</kbd> | Line |
| <kbd>T</kbd> | Text (or double-click empty canvas) |
| <kbd>N</kbd> | Sticky note |
| <kbd>R</kbd> / <kbd>O</kbd> | Rectangle / ellipse; more shapes under the toolbar's last button |
| <kbd>K</kbd> | Laser pointer |

The **style panel** appears when something is selected: colour (12 inks), fill, stroke, size, font (hand-drawn, sans,
serif, mono), alignment, and arrowheads.

## Editing

| Shortcut | Does |
|---|---|
| <kbd>Ctrl</kbd> <kbd>Z</kbd> / <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Z</kbd> (or <kbd>Ctrl</kbd> <kbd>Y</kbd>) | Undo / redo |
| <kbd>Ctrl</kbd> <kbd>A</kbd> | Select everything |
| <kbd>Ctrl</kbd> <kbd>D</kbd> | Duplicate |
| <kbd>Ctrl</kbd> <kbd>C</kbd> / <kbd>X</kbd> / <kbd>V</kbd> | Copy, cut, paste (also between Plane windows) |
| <kbd>Delete</kbd> | Delete the selection |
| <kbd>Enter</kbd> | Edit the text of the selected shape or note |
| Arrow keys | Nudge 1 px (with <kbd>Shift</kbd>, 10 px) |
| <kbd>]</kbd> / <kbd>[</kbd> | Bring forward / send backward (with <kbd>Shift</kbd>: to the front / back) |
| <kbd>Shift</kbd> <kbd>L</kbd> | Lock or unlock |
| <kbd>Alt</kbd> + drag | Drag a copy |
| <kbd>Shift</kbd> + drag | Move along one axis; resize keeping proportions |
| <kbd>Esc</kbd> | Clear the selection, then go back to the select tool |

Right-click anything for the same commands in a menu.

## Snap guides

While you move or resize something, its edges and centre snap to the edges and centres of the things around it, and to
equal spacing between two neighbours. Pink dashed lines show what lines up, and pink labels give the gaps in pixels.
Hold <kbd>Ctrl</kbd> to place things freely.

![Snap guides while dragging a sticky note](images/guides.png)

## Sticky notes

Press <kbd>N</kbd> and click. Notes are square paper with a hand-drawn font; long text makes the note grow, and a single
long word shrinks to fit. While typing in a note:

- <kbd>Tab</kbd> / <kbd>Shift</kbd> <kbd>Tab</kbd>: a new note to the right / left, same colour and size
- <kbd>Ctrl</kbd> <kbd>Enter</kbd> / <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Enter</kbd>: a new note below / above

## Pictures and videos

Drag image or video files onto the canvas, paste them, or use the picture button in the toolbar. They are stored in
`data/media/`. Videos get a player with sound: play, seek with a time preview, volume, speed and full screen. Pasting plain text
makes a text shape.

## Widgets on the canvas

A widget is a live web page inside a card. Hover it (or select it) to see its name above the top-left corner, with
buttons to export it as a `.plane` package, reload it, or remove it. Drag it by that name; click inside to use it.
New widgets land in free space where you are looking. If a widget's folder is deleted, its card says so and offers to
take it off the canvas. See [Building widgets](widgets.md).

## Workspaces and incognito

The workspace chip at the top left (next to **plane**) switches between canvases, makes new ones, and renames or deletes
them. Each workspace has its own widgets, drawings and media.

A workspace can be made **incognito**: everything in it is encrypted on disk with a key made from your password
(scrypt, then AES-256-GCM; media uses AES-256-CTR so videos can still seek). It locks whenever Plane starts or you switch away, and nothing in it can be read until you
unlock it again. There is no way to recover a forgotten password. You can make it a normal workspace again with the
password.

## Light and dark

The sun button switches between the light skin and the dark one (*midnight*). Widgets follow along.

![Plane in the dark skin](images/dark.png)
