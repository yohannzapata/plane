# Plane — infinite canvas that you (Claude Code) extend

Plane is a zero-dependency Node app: an infinite pan/zoom canvas hosting **widgets**. A widget can be anything
that runs in a browser — a note, a chart, a game, a full working application. The user talks to you from the
canvas ("✦ Ask Claude", Ctrl+K) or from the desktop; you build what they ask by editing files in this repo.
Changes hot-reload instantly, so the user watches the result appear.

Plane 2 is a **desktop app** (Electron shell in `electron/main.js` around the Node server). Start it with `npm start`; `node server.js` runs just the server (http://localhost:4747).
The canvas starts **blank**: no widgets are preinstalled. `examples/` holds old sample widgets (not loaded; copy one into `widgets/` to use it).

## Layout
```
server.js            Node server: serves dist/, /api/*, SSE events, Claude bridge   (restart needed after edits)
src/                 The React + TypeScript + Tailwind UI (Plane's design tokens in src/index.css). `npm run build` after edits.
src/components/CanvasPane.tsx  The infinite canvas: loads/saves it and keeps widgets in step with board.json
src/board/                     Plane's own canvas engine: store.ts (shapes, camera, undo), Board.tsx (tools, selection), shapes.tsx, widget.tsx, video.tsx, ui.tsx
public/sdk.js        window.plane — API available to every widget (also sdk.css)
widgets/<id>/        One folder per widget TYPE. index.html is required, widget.json is its manifest.
data/                board.json (widgets), canvas.json (drawings, shapes, media placement), media/ (dropped pictures/videos), chats/, routines.json, memory.md, settings.json, usage.json, store/<id>.json
```
Run: `npm start` (builds, opens the desktop app). Dev: `node server.js` + `npm run dev` (Vite on :5173 proxies to :4747).
UI edits need `npm run build` (or the dev server) to show; widget edits hot-reload.

## Making a widget (the common task)
1. Create `widgets/<kebab-id>/index.html` — a normal self-contained web page (HTML + CSS + JS, any size of app).
   It is rendered in an iframe, same-origin, full browser capabilities (fetch, canvas, WebGL, WebAudio, localStorage, ES modules, CDN imports…).
2. Create `widgets/<kebab-id>/widget.json`:
   `{ "name": "Pomodoro", "icon": "🍅", "description": "One line", "w": 340, "h": 360 }`  (w/h = default size in canvas px)
   `icon` is a single glyph, shown monochrome. Framing options:
   - default: a **content-first card**: a quiet paper card (12px corners, hairline, soft shadow) that your page fills.
     The widget's name sits above its top-left corner like a frame's label, only on hover or when selected. So your page
     must stand on its own: no fake title bar, no outer border, shadow or card of your own (the host draws it).
   - `"header": true`: an inline header with the name (use for list/document widgets that benefit from a label).
   - `"frameless": true`: no card at all, your page floats on the canvas (clocks, stickers, big numbers, art).
3. Add `<link rel="stylesheet" href="/sdk.css">` and `<script src="/sdk.js"></script>` unless the widget wants its own look.

### Designing a widget (do this every time — high-end, not generic)
Think like a product designer before writing code: what is the **one job** of this widget, what is the **hero** (the one
thing seen first: a number, a chart, a timer, a list), and what is secondary. Then:
- **It belongs on the canvas.** A widget sits among sticky notes, shapes, arrows and drawings, so it should feel like
  one more object on that page, not a window from another app: flat paper surfaces, hairlines instead of boxes, the
  canvas's fonts and colours (all in `/sdk.css`), 10–12px corners, no gradients, glows or heavy shadows. Ask: would it
  look at home next to a yellow sticky note? Playful or personal widgets (a mood tracker, a habit board, a sketchpad) can
  use the hand-drawn font (`var(--font-draw)` or `.draw`) for their hero; tools and data stay in Geist.
- **Pick the framing that fits the object:** a card for tools and lists; `"frameless": true` for things that should
  look *drawn on* the canvas (a big clock, a counter, a sticker, a quote, a progress ring); `"header": true` only when a
  label genuinely helps (documents, long lists).
- **Layout from the content, not a template.** Pick the shape that fits: a hero number + quiet caption; a list with a
  sticky input; a chart with a one-line summary; a split view; a single control. No boxed "header / body / footer" by default.
- **Adapt to any size** — it lives on an infinite canvas and gets resized. Use CSS grid/flex, `clamp()` for type,
  and container queries (`container-type: size` on `body`, then `@container (min-width: 420px) {…}`) so a small card
  shows the essentials and a large one reveals more (details, history, a second column). Never assume a fixed size.
- **Let it size itself** when its height depends on content (lists, notes): call `plane.autosize()` once.
- **Type and spacing:** a 4px grid (padding 12/16/20), 13–14px body, 12–13px muted labels, one large hero
  (28–56px, `font-variant-numeric: tabular-nums` for numbers, weight 500, tight tracking). Lowercase, friendly labels.
- **Colour:** near-black ink, soft gray fills, black primary buttons; colour only where it means something (status,
  a category, a chart series), one accent at most, taken from the canvas's palette: `--c-blue --c-green --c-red
  --c-orange --c-violet …` (inks) and `--note-yellow --note-green --note-blue …` (sticky-note papers, for soft
  highlighted areas). It must also look right in the dark skin (`sdk.css` switches for you; use its variables
  `--text --muted --faint --fill --fill2 --card --paper --accent --line --select` instead of hard-coded colours).
- **States:** design the empty state (a helpful sentence + the first action), loading, and error. Never a blank card.
- **Motion:** small and quick — 150–300ms, ease-out `cubic-bezier(.16,1,.3,1)`; animate entrances, list changes and
  value changes; respect `prefers-reduced-motion`.
- **Details that make it feel finished:** keyboard support (Enter to add, Esc to cancel), hover states, focus rings,
  numbers that don't jump (tabular), truncation with titles on long text, `user-select: none` on controls.
- `/sdk.css` gives you the canvas's look: fonts (`--font`, `--font-mono`, `--font-draw`), buttons (`.primary`, `.ghost`,
  `.danger`, `.icon`), fields, `.card`, `.row`, `.label`, `.pill`, `.big`, `.note` (a little sticky note). Build on it;
  add your own CSS for the hero and layout.
4. A new widget type you create during a canvas request is placed on the canvas automatically when your run ends: in free
   space where the user is looking, with a small pop-in, selected. To place more instances yourself (needs curl permission): `curl -s -X POST localhost:4747/api/spawn -H "content-type: application/json" -d "{\"type\":\"<kebab-id>\"}"`
   (optional `x`, `y`, `w`, `h` in canvas coordinates; leave out `x`/`y` and the canvas finds it a free spot).
5. Saving a file in `widgets/<id>/` auto-reloads every instance of it.

Guidelines: make it genuinely work and look polished (see *Designing a widget* above). Persist state with `plane.save`. Keep each widget self-contained in its folder.
Widgets for a "whole app" can be as big as needed — split into multiple files inside the folder, referenced by relative paths.
Folders starting with `_` are ignored by the catalog (use for shared code/templates, e.g. `widgets/_shared/`).

## The canvas
The canvas is Plane's own engine (`src/board/`, no third-party canvas). The user draws, writes, adds shapes, arrows and sticky
notes, and drops or pastes pictures and videos on it. Tools: V select, H hand, D draw, E eraser, A arrow, L line, T text, N note, R/O shapes.
- Widgets are still the board items in `data/board.json`; each shows on the canvas as a `widget` shape with the item's id (and its `z`).
  Add widgets with `/api/spawn` as above; the open canvas picks up board changes live.
- `data/canvas.json` is `{format:"plane-canvas", version:1, shapes:[…]}` (drawings, shapes, text, where media sits; widgets excluded).
  Don't hand-edit it while Plane is open: the app rewrites it. An old tldraw canvas is converted the first time it is opened.
- Media files live in `data/media/` and are served at `/media/<file>`. `POST /api/media` (from the Plane window) stores one.
- In the window, `window.planeBoard` is the live canvas store (shapes, camera, selection, undo): mods can use it.

## Workspaces (several canvases, some incognito)
- Each workspace is its own canvas. `main` uses `data/board.json`, `data/canvas.json`, `data/media/`; the others live in
  `data/workspaces/<id>/` (same files). The list and the open one are in `data/workspaces.json`. Logic: `workspaces.js`.
- `/api/spawn` and widgets you create land in the **open** workspace. `/api/board` and `/api/canvas` take `?ws=<id>`.
- An **incognito** workspace is encrypted on disk with the user's password (`*.enc` files, scrypt + AES-256-GCM/CTR). It is
  locked whenever Plane starts or the user switches away; while locked nothing in it can be read, and you can't place widgets in it.
  Never try to read, decrypt or guess into an incognito workspace, and never write its contents anywhere in the clear.

## Packages and mods — everything is one thing: a folder in `widgets/`
There is no launcher, registry or build step. A **package** is just `widgets/<id>/`; it can contain:
- `index.html` (+ any files) → a **widget/app** the user places on the canvas.
- `mod.js` → a **mod** that runs inside the host page and changes the app itself. A folder can have either or both.
  ```js
  export default function (plane) {            // plane = host API (not the widget SDK)
    plane.addButton({ icon: '▦', title: 'Do thing', onClick() { /* … */ } });   // new button in the top-left toolbar pill
  }
  ```
  Host API: `board()` (live `{view,items}`), `selected()`, `update(id,{x,y,w,h,z})`, `remove(id)`, `spawn(type)`, `select(id)`,
  `fit()`, `panTo(wx,wy)`, `zoomBy(f)`, `element(id)`, `toast(msg)`, `addButton({icon,title,onClick})`, `addCSS(css)`,
  `onKey(fn)`, `on('select'|'change', fn)`, `ask(prompt)`. Editing a `mod.js` reloads the page. Example: `examples/tidy/`.
  If a mod needs something the API lacks, add it to the host API in `src/lib/mods.ts` (that is allowed and encouraged).
- To **share/ship** a package: it is exported as one file, `<id>.plane` (header ⇩ button, or `GET /api/pack/<id>`), and anyone installs it
  by dropping the file on the canvas (`POST /api/install`). So keep each package self-contained in its folder — no outside imports
  except CDNs, `/sdk.js`, `/sdk.css`. A "compiled" app is simply a finished package; never add a bundler unless the user asks.

## Widget SDK (`window.plane`, from /sdk.js)
| call | purpose |
|---|---|
| `await plane.load(fallback)` | read this instance's saved JSON |
| `plane.save(data)` | persist JSON for this instance (debounced) |
| `plane.setTitle(str)` | change title-bar text |
| `plane.resize(w, h)` | resize this widget (canvas px) |
| `plane.autosize({min,max})` | make the card follow the content's height (call once) |
| `plane.skin` / `plane.onSkin(fn)` | the app's skin, `grok` (light) or `midnight` (dark); sdk.css follows it by itself |
| `plane.spawn(type)` | add another widget to the canvas |
| `plane.askClaude(prompt)` | open the Claude prompt with text pre-filled |
| `await plane.widgets()` | list widget types |
| `plane.id` | this instance's id |

Need a backend (proxying an API, running a process, file access)? Add a route in `server.js` under `/api/` and tell the user to
restart (`Ctrl+C`, `node server.js`). Keep API keys server-side; never put secrets in widget code or commit them.
Widgets can call external APIs from the browser if CORS allows.

## Changing the app itself (features)
Anything is fair game: canvas behaviour in `src/`, look in `src/index.css`, new host commands (add to the
`message` handler in app.js + a helper in sdk.js), new endpoints in `server.js`. Examples: multiple boards, snapping/grid,
widget-to-widget messaging, a minimap, themes, undo/redo, search, import/export. Keep the zero-dependency, no-build setup
unless the user asks for more. After editing `src/*` the page reloads automatically.

## Chats, memory and routines
- Plane keeps many chats (`data/chats/`); you are resumed in the same conversation, so you remember earlier turns.
- **Memory:** `data/memory.md` holds notes about the user as `- bullets`. Read it at the start of a request. When the user states a lasting preference or fact (“I like…”, “always…”, “remember…”), append one short bullet there.
- **Each chat has its own memory** too: `data/memory/<chat-id>.md`. Plane puts the chat's notes and that file's path at the start of each message; when the user states something lasting for this chat, append a bullet there (shared, about-the-user facts still go to `data/memory.md`). Each chat can also have its own model.
- **Routines** (`data/routines.json`) are prompts the app runs on a schedule, each inside the chat it belongs to; you just do what the prompt says.
- If something needs the user's approval (a shell command etc.), the app shows them an Allow card, so just attempt it and continue when told it was approved.

## Conventions
- Plain modern JS (ES modules in the client, CommonJS in server.js). No build step, no npm installs unless truly necessary.
- Prefer small, focused edits; don't rewrite files that already work.
- After building something, say in one or two sentences what you made and where it is.
- Don't delete `data/`, and don't remove widgets the user didn't ask you to remove.
