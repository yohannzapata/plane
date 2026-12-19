# Building widgets

A widget is a plain web page in a folder. Usually you ask the chat to make one, but you can write them by hand too, and
this page is the reference for both. Saving any file in a widget's folder reloads every copy of it on the canvas.

![Installed widgets in Settings](images/settings-widgets.png)

## A widget in two files

```
widgets/
  pomodoro/
    index.html     the page (required)
    widget.json    its manifest
```

`widget.json`:

```json
{ "name": "Pomodoro", "icon": "◔", "description": "A 25-minute focus timer", "w": 320, "h": 340 }
```

| Field | Meaning |
|---|---|
| `name` | Shown above the card on hover and in Settings. |
| `icon` | One glyph, shown monochrome. |
| `description` | One line, shown in Settings and the add menu. |
| `w`, `h` | Default size on the canvas, in canvas pixels. |
| `header` | `true` for an inline header with the name (documents, long lists). |
| `frameless` | `true` for no card at all: the page floats on the canvas (clocks, stickers, big numbers). |

`index.html` is a normal, self-contained page. It runs in a same-origin iframe with full browser abilities (fetch,
canvas, WebGL, Web Audio, localStorage, ES modules, CDN imports). A bigger app can split into more files in the same
folder and reference them by relative paths.

```html
<!doctype html>
<link rel="stylesheet" href="/sdk.css">
<script src="/sdk.js"></script>
<body>
  <div class="big" id="n">0</div>
  <button class="primary" id="add">+1</button>
  <script>
    let n = 0;
    plane.load(0).then((v) => { n = v; show(); });
    function show() { document.getElementById('n').textContent = n; }
    document.getElementById('add').onclick = () => { n++; show(); plane.save(n); };
  </script>
</body>
```

## The SDK: `window.plane`

Include `/sdk.js` to get it.

| Call | Does |
|---|---|
| `await plane.load(fallback)` | Reads this copy's saved JSON (or `fallback`). |
| `plane.save(data)` | Saves JSON for this copy (debounced). Stored in `data/store/<id>.json`. |
| `plane.setTitle(text)` | Changes the name shown above the card. |
| `plane.resize(w, h)` | Resizes this widget, in canvas pixels. |
| `plane.autosize({ min, max })` | Makes the card follow the page's height. Call once. |
| `plane.skin` / `plane.onSkin(fn)` | The app's skin, `grok` (light) or `midnight` (dark). `sdk.css` follows it by itself. |
| `plane.spawn(type)` | Adds another widget to the canvas. |
| `plane.askClaude(prompt)` | Opens the chat with the text filled in. |
| `await plane.widgets()` | Lists the installed widget types. |
| `plane.id` | This copy's id. |

## Looking at home on the canvas

`/sdk.css` gives widgets the canvas's look, in both skins:

- **Fonts:** `--font` (Geist), `--font-mono` (Geist Mono), `--font-draw` (Shantell Sans, the hand-drawn one; or the `.draw` class).
- **Colours:** `--text --muted --faint --fill --fill2 --card --paper --accent --line --select`, the 12 inks
  `--c-blue --c-green --c-red --c-orange --c-violet …`, and sticky-note papers `--note-yellow --note-green --note-blue …`.
- **Pieces:** buttons (`.primary`, `.ghost`, `.danger`, `.icon`), fields, `.card`, `.row`, `.label`, `.pill`, `.big`, `.note`.

Guidelines that keep widgets feeling like part of the page:

- Give it one job and one hero (a number, a chart, a list). Let the card be the frame: no fake title bar, outer border or
  shadow of your own.
- Adapt to any size with grid, flex, `clamp()` and container queries; a bigger card can show more.
- Design the empty, loading and error states. Keep motion small (150–300 ms) and respect `prefers-reduced-motion`.
- Use the variables above instead of fixed colours so the dark skin works.

## Placing widgets

A widget type the AI creates during a chat is placed on the canvas automatically when its run ends. You can also place
one from the **+** menu, or with the API:

```bash
curl -X POST localhost:4747/api/spawn -H "content-type: application/json" -d '{"type":"pomodoro"}'
```

Optional `x`, `y`, `w`, `h` are canvas coordinates; leave out `x` and `y` and the canvas finds free space.

## Packages: sharing a widget

A **package** is just a folder in `widgets/`. Export one as a single `<id>.plane` file from the card's ⇩ button, from
Settings, or with `GET /api/pack/<id>`. Anyone installs it by dropping the file on their canvas. Keep packages
self-contained: no imports from outside their folder except CDNs, `/sdk.js` and `/sdk.css`.

Folders whose names start with `_` are ignored (useful for shared code or templates).

## Mods: changing the app

A folder can also hold a `mod.js`, which runs inside Plane's own page and changes the app. A folder can have a widget,
a mod, or both. `examples/tidy/` is a mod that adds a button to arrange every widget into a grid.

```js
export default function (plane) {
  plane.addButton({ icon: '▦', title: 'Tidy up', onClick() { /* … */ } });
}
```

| Host API | Does |
|---|---|
| `board()` | The live `{ view, items }`. |
| `selected()`, `select(id)` | The selection. |
| `update(id, { x, y, w, h, z })`, `remove(id)`, `spawn(type)` | Change widgets. |
| `fit()`, `panTo(x, y)`, `zoomBy(f)` | Move the view. |
| `element(id)` | A widget's DOM element. |
| `toast(text)`, `addButton({ icon, title, onClick })`, `addCSS(css)` | Add to the interface. |
| `onKey(fn)`, `on('select' \| 'change', fn)` | Listen. |
| `ask(prompt)` | Send a prompt to the chat. |

`window.planeBoard` is the live canvas store (shapes, camera, selection, undo) for mods that need more. Editing a
`mod.js` reloads the page.

## A backend for a widget

When a widget needs a server (proxying an API with a secret key, running a process, reading files), add a route under
`/api/` in `server.js` and restart Plane. Keep keys on the server, never in widget code.
