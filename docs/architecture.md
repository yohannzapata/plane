# Architecture

Plane is three small pieces: a Node server with no dependencies, a React interface, and an Electron shell around both.
The AI is whichever command-line tool you have (Claude Code, Codex or Gemini); the server runs it in the project folder,
so the AI edits the same files Plane serves, and the result shows up live.

```
┌──────────────────────────── Electron shell (electron/main.js) ────────────────────────────┐
│  main window          quick-ask window (Ctrl+Shift)        tray · banners · taskbar badge  │
│      │                        │                                                            │
│      ▼                        ▼                                                            │
│  React UI (src/) ◄──── SSE /api/events ────┐                                               │
│      │  canvas engine (src/board/)          │                                               │
│      │  widgets: iframes  /widgets/<id>/    │                                               │
│      ▼                                      │                                               │
│  Node server (server.js, 127.0.0.1:4747) ───┘── spawns ──► claude / codex / gemini         │
│      │                                                        │  (edits widgets/, src/…)    │
│      ▼                                                        ▼                             │
│  data/  (board, canvas, chats, memory, media, store)     widgets/ (fs.watch → live reload)  │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```

## Folders

```
server.js          the server: static files, /api/*, live events, the AI bridge, routines, plan usage
connectors.js      connected apps (MCP servers): catalog, OAuth sign-in, sealed tokens
workspaces.js      several canvases; incognito ones encrypted with a password
electron/          the desktop shell: main.js (windows, tray, quick ask, notifications), preload.js, ctrlshift.ps1
src/               the interface: React 19 + TypeScript + Tailwind 4, built by Vite into dist/
  board/           the canvas engine: store.ts (shapes, camera, undo), Board.tsx (tools, selection, snapping),
                   shapes.tsx, widget.tsx, video.tsx, snap.ts, notes.ts, ui.tsx (toolbar, style panel, menus)
  components/      the app around the canvas: chat, switcher, settings, apps, routines, quick ask…
  lib/             api, live events, notifications, mods, voice, toasts
public/            sdk.js and sdk.css for widgets, fonts
widgets/           installed widgets and mods, one folder each (empty at first; ignored folders start with _)
examples/          sample widgets and a sample mod, not loaded
scripts/           screenshots/ regenerates the images in docs/images
data/              your data (not committed)
```

## How a request flows

1. You send a message. The interface posts it to `POST /api/ai`.
2. The server builds the prompt (the chat's instructions, memory notes and switched-on skills go first) and starts the
   AI's command with it on **standard input**: nothing you type is ever put on a command line. Only fixed or validated
   values (the model name, the permission mode) are passed as arguments.
3. The AI's output streams back as JSON lines; the server turns it into chat messages (text, tool steps, errors,
   approval cards) and broadcasts each one on the event stream.
4. Meanwhile the AI writes files. A watcher on `widgets/` reloads every open copy of a changed widget; a changed
   `mod.js` reloads the page.
5. When the run ends, any new widget type is placed on the canvas, and a `notify` event tells the interface to show a
   banner if you are elsewhere.

## Server API

All routes are on `127.0.0.1` only. Routes that change connections, workspaces or project files also check that the
request comes from Plane's own window (its Origin and Host).

| Route | Does |
|---|---|
| `GET /api/events` | Server-sent events: AI progress, board, catalog, widget and mod changes, notifications. |
| `GET /api/info`, `PUT /api/settings` | App info; default model and permission mode. |
| `GET /api/widgets` | The widget catalog. |
| `POST /api/spawn` | Place a widget: `{ type, x?, y?, w?, h? }`. |
| `GET/PUT /api/board`, `PUT /api/board/view` | Widgets on the canvas, and the view. `?ws=<id>` for another workspace. |
| `GET/PUT /api/canvas` | Drawings, shapes, text, notes, media placement. |
| `POST /api/media` | Store a dropped picture or video. Served from `/media/<file>`. |
| `GET/PUT /api/store/<id>` | A widget's saved data. |
| `GET /api/pack/<id>`, `POST /api/install` | Export and install `.plane` packages. |
| `GET/POST /api/chats`, `GET/PUT/DELETE /api/chats/<id>` | Chats. Also `/files`, `/memory`, `/usage`, `/clear`. |
| `POST /api/ai`, `/api/ai/stop`, `/api/ai/approve` | Send a message, stop a run, answer an approval card. |
| `GET /api/quick` | The quick-ask chat. |
| `GET/PUT /api/memory` | Notes about you. |
| `GET/PUT /api/routines`, `POST /api/routines/<id>/run` | Routines. |
| `GET/PUT /api/skills` | Skills. |
| `GET /api/usage`, `GET /api/plan-usage` | Runs and costs; your AI plans' real limits. |
| `GET /api/providers`, `POST /api/providers/<id>/install\|signin` | The AI tools: installed, signed in. |
| `/api/connections…` | Connected apps (MCP servers). |
| `/api/workspaces…` | Workspaces: create, open, rename, lock, unlock, make incognito or normal. |
| `GET/PUT /api/file` | Read or edit a text file of the project (never `data/`, secrets, `node_modules`, `dist` or `electron`). |

## The canvas engine

`src/board/` is Plane's own engine. Shapes are immutable records in a `Store`; every change goes through it, so it can
batch changes into one undo step, tell listeners, and save. The camera maps page to screen as
`screen = (page + camera) × zoom`. Widgets are shapes of type `widget` whose id is the board item's id, so
`data/board.json` (what the AI and `/api/spawn` use) and the canvas stay the same thing. Pen strokes are shaped by
perfect-freehand. `window.planeBoard` exposes the live store to mods and for debugging.

## Security and privacy

- The server listens on `127.0.0.1` only.
- What you type reaches the AI over standard input, never through a shell command line.
- The AI runs with the permission mode you chose; anything outside it becomes a card you approve.
- Connected-app tokens are sealed with AES-256-GCM. AI plan-usage tokens are read on your computer and sent only to the
  service that issued them.
- Incognito workspaces are encrypted with a key derived from your password (scrypt); the key lives only in memory while
  the workspace is unlocked.
- Packages and mods run code with full access to the canvas, so Plane asks before installing one.

## Building and checking

```bash
npm run build          # type-check and build the interface into dist/
node --check server.js # syntax-check the server
npm run screenshots    # regenerate docs/images (after a build)
```
