# Getting started

## What you need

- **Windows, macOS or Linux.** Plane is built and tested mostly on Windows; a few extras (the <kbd>Ctrl</kbd> <kbd>Shift</kbd>
  tap and voice typing through <kbd>Win</kbd> <kbd>H</kbd>) are Windows only.
- **[Node.js](https://nodejs.org) 20.19 or newer**, with npm.
- **An AI on the command line**, signed in:
  - [Claude Code](https://docs.anthropic.com/en/docs/claude-code) (`claude`), the default, or
  - ChatGPT's [Codex CLI](https://github.com/openai/codex) (`codex`), or
  - the [Gemini CLI](https://github.com/google-gemini/gemini-cli) (`gemini`).

  Plane can install Codex and Gemini for you from a chat's model picker, then open their sign-in.

## Install and run

```bash
git clone https://github.com/yohannzapata/plane.git
cd plane
npm install
npm start
```

`npm start` builds the interface and opens the desktop app. Closing the window hides Plane to the system tray, so the
quick-ask shortcut keeps working; quit it from the tray icon.

Other ways to run it:

| Command | What it does |
|---|---|
| `npm start` | Builds the UI and opens the desktop app. |
| `npm run server` | Runs only the server; open http://localhost:4747 in a browser. |
| `npm run dev` | Vite dev server with hot reload on :5173 (run `npm run server` next to it). |
| `npm run build` | Type-checks and builds the UI into `dist/`. |
| `npm run screenshots` | Regenerates the images in `docs/images/` from a demo canvas. |

Environment variables: `PORT` (default 4747), `PLANE_DATA` (where your data lives, default `./data`),
`PLANE_WIDGETS` (the widgets folder, default `./widgets`), and `CLAUDE_BIN`, `CODEX_BIN`, `GEMINI_BIN` to point at a
specific AI command.

## Your first widget

1. Open the chat on the right (or press <kbd>Ctrl</kbd> <kbd>K</kbd>).
2. Ask for something: *"make me a pomodoro timer"*, *"a habit tracker for this week"*, *"a tiny synth with a keyboard"*.
3. The AI writes `widgets/<id>/index.html` and `widget.json`. When its run ends, the new widget pops onto the canvas in
   free space where you are looking.
4. Ask for changes in the same chat (*"make the buttons bigger"*): every open copy of the widget reloads as its files change.

![The chat building widgets on the day board](images/hero.png)

The canvas starts blank. The `examples/` folder has sample widgets (agenda, chart, clock, note, table, tasks, water and
more); copy any of them into `widgets/` to use it.

## Ask from anywhere

On Windows, tap <kbd>Ctrl</kbd> and <kbd>Shift</kbd> together (and let go) anywhere on your desktop. A small prompt
appears by your cursor: type, press <kbd>Enter</kbd>, and the answer opens underneath. <kbd>Esc</kbd> puts it away.

![The quick-ask prompt](images/quick-ask.png)

## Where your data lives

Everything stays on your computer, in `data/` (or `PLANE_DATA`). It is ignored by git.

| File or folder | Holds |
|---|---|
| `board.json` | The widgets on the main canvas, and where you were looking. |
| `canvas.json` | Drawings, shapes, text, sticky notes and where pictures and videos sit. |
| `media/` | Pictures and videos you dropped on the canvas. |
| `store/<id>.json` | Each widget's saved data. |
| `chats/`, `memory/` | Your chats, and each chat's own notes. |
| `memory.md` | Notes about you that every chat can read. |
| `routines.json`, `skills.json`, `settings.json`, `usage.json` | Routines, skills, settings and usage history. |
| `workspaces/`, `workspaces.json` | Your other canvases (incognito ones are encrypted). |

Back it up by copying the folder while Plane is closed.
