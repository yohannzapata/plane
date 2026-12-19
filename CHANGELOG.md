# Changelog

All notable changes to Plane are listed here. Versions follow [Semantic Versioning](https://semver.org).

## 1.0.0 (2026-12-19)

The first public release.

### Canvas
- Plane's own infinite canvas engine: pan, zoom, select, move, resize and rotate, with undo and redo for everything.
- Pen with pressure and a highlighter, shapes (rectangles, ellipses, stars, hearts, clouds and more), arrows whose ends
  stick to shapes, lines, text, a laser pointer and an eraser.
- Sticky notes with a hand-drawn font that grow with their text; Tab and Ctrl+Enter add the next note beside or below.
- Snap guides while moving or resizing: edges, centres and equal spacing, with the gaps measured in pixels.
- Pictures and videos by drag and drop, paste or the toolbar; a video player with sound, seek, speed and full screen.
- A style panel (12 colours, fill, stroke, size, font, alignment, arrowheads), a context menu, copy and paste,
  layering and locking.
- Several workspaces, and incognito workspaces encrypted with a password.
- Light and dark skins.

### Widgets
- Widgets are plain web pages in `widgets/<id>/`, shown as quiet cards (or frameless) that reload live as their files change.
- The `window.plane` SDK and `sdk.css`: saved data, resizing, auto-height, the canvas's fonts and colours in both skins.
- New widgets land in free space where you are looking; a widget whose files are gone says so instead of a blank page.
- Packages: export any widget as one `.plane` file and install it by dropping it on the canvas.
- Mods: a folder's `mod.js` changes the app through a host API, with buttons in the toolbar.
- Sample widgets and a sample mod in `examples/`.

### Chats and AI
- A chat beside the canvas that builds with Claude Code, ChatGPT's Codex CLI or the Gemini CLI, with a model per chat
  and a backup model.
- Many chats, each with its own memory, instructions, routines, skills, voice and usage; pin, archive and mark unread.
- Permission modes, and approval cards for anything the AI may not do on its own.
- Notes about you that every chat reads; routines on a schedule; skills you switch on per chat.
- Voice: dictation, read-aloud replies and a hands-free voice mode.
- Connected apps (MCP servers) such as GitHub, Linear, Notion, Stripe and Slack, or any server you add.
- Your real AI plan usage, and each chat's share of it.
- Quick ask: tap Ctrl+Shift anywhere on the desktop for a small prompt by your cursor (Windows).
- Notifications: desktop banners and a soft ping when a chat finishes, needs you or fails, with an unread count on the
  taskbar icon.

### App
- A desktop app (Electron) that keeps running in the tray, with its own title bar.
- Documentation with screenshots, and a script that regenerates them.
