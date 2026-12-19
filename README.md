<div align="center">

# Plane

**An infinite canvas you extend by talking to an AI.**
Ask for a widget, an app or a new feature, and watch it appear on the canvas.

[Getting started](docs/getting-started.md) · [The canvas](docs/canvas.md) · [Chats & AI](docs/ai.md) · [Building widgets](docs/widgets.md) · [Architecture](docs/architecture.md) · [Changelog](CHANGELOG.md)

![Plane: a day board with widgets, sticky notes and a chat that builds them](docs/images/hero.png)

</div>

## What it is

Plane is a desktop app whose main view is an endless pan-and-zoom canvas. You draw on it, write on it, drop pictures and
videos on it, and place **widgets** on it: small self-contained web apps such as a task list, a chart, a clock or a game.

The twist is that you don't install widgets, you **ask for them**. A chat sits beside the canvas, connected to Claude Code
(or ChatGPT's Codex, or Gemini) running on your computer. It edits Plane's own files, so a new widget shows up on the
canvas the moment it is written, and it can change the app itself too.

## Highlights

| | |
|---|---|
| **An infinite canvas of its own.** Pen, shapes, arrows that stick to things, text, sticky notes, pictures and videos with sound. Snap guides with distances while you move things. Undo for everything. | ![Snap guides while dragging a sticky note](docs/images/guides.png) |
| **Widgets on demand.** Every widget is a plain web page in `widgets/<id>/`. Ask the chat for one, or write it yourself with the small `window.plane` SDK. | ![The canvas without the chat](docs/images/canvas.png) |
| **A chat for every project.** Many chats, each with its own memory, model, routines, skills and voice. Risky actions arrive as cards you approve with one tap. | ![Plane in the dark skin](docs/images/dark.png) |
| **Ask from anywhere.** Tap <kbd>Ctrl</kbd> <kbd>Shift</kbd> anywhere on your desktop and a small prompt appears by your cursor. | ![The quick-ask prompt](docs/images/quick-ask.png) |
| **Notifications.** A banner and a soft ping when a chat finishes, needs your OK or fails, with an unread count on the taskbar. | ![Notification settings](docs/images/settings-notifications.png) |

Also: several **workspaces** (canvases), some of them **incognito** and encrypted with a password; **connected apps**
(MCP servers such as GitHub, Notion or Linear); your real **AI plan usage**; **packages** you can share as a single
`.plane` file; and **mods** that change the app from a widget folder.

## Quick start

You need [Node.js](https://nodejs.org) 20.19 or newer and [Claude Code](https://docs.anthropic.com/en/docs/claude-code)
signed in on your computer (ChatGPT's Codex CLI and the Gemini CLI also work, and Plane can install them for you).

```bash
git clone https://github.com/yohannzapata/plane.git
cd plane
npm install
npm start
```

`npm start` builds the interface and opens the desktop app. Then ask the chat for something, for example
*"make me a pomodoro timer"*. More in [Getting started](docs/getting-started.md).

## Documentation

- [Getting started](docs/getting-started.md): install, first run, your first widget, where your data lives.
- [The canvas](docs/canvas.md): tools, keyboard shortcuts, sticky notes, snap guides, media, workspaces and incognito.
- [Chats & AI](docs/ai.md): models, approvals, memory, routines, skills, voice, connected apps, quick ask, notifications, usage.
- [Building widgets](docs/widgets.md): the widget manifest, framing, the `window.plane` SDK, packages and mods.
- [Architecture](docs/architecture.md): how the pieces fit, the server's API, the data folder and security.

## Privacy

Everything runs on your computer. Your canvases, chats, memory and settings stay in the `data/` folder (never committed).
Plane talks to the AI through the command-line tool you already use, so your messages go only where that tool sends them.

## License

[AGPL-3.0-only](LICENSE). Third-party notices are in [NOTICE.md](NOTICE.md).
