# Chats & AI

The chat beside the canvas is how you build in Plane. Each message runs the AI's command-line tool on your computer
(Claude Code by default) inside the Plane folder, so it can create widgets, edit them, and change the app itself.

![A chat building widgets](images/hero.png)

## Chats

- Make as many chats as you like, one per project or idea. The chat list (the title at the top of the window, or the
  switcher in the chat) shows which are working, which have unread replies (a blue dot) and which are waiting for you
  (an orange dot). Right-click a chat to pin, rename, mark unread, archive or delete it.
- <kbd>Ctrl</kbd> <kbd>K</kbd> opens the chat and puts the cursor in it. Drag the chat's left edge to resize it, or most
  of the way to the right to close it; the pill at the bottom of the canvas brings it back and also works on its own.
- Each chat is resumed in the same conversation, so it remembers earlier turns.

### A chat's profile

Click the chat's name at the top to open its profile:

- **Model**, plus a **backup** that takes over once if the main model fails without answering.
- **Instructions** that go with every message in this chat.
- **Memory**: the chat's own notes (see below).
- **Routines** that run in this chat.
- **Skills** switched on for this chat.
- **Voice**: which voice reads replies, how fast, in which language.
- **Files** this chat made, with a viewer and editor, and the widgets it built.
- **Usage**: the plan limits of the AI it runs on.

## Models

| AI | Command | Models |
|---|---|---|
| Claude | `claude` (Claude Code) | Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5, or the latest Sonnet / Opus / Haiku |
| ChatGPT | `codex` (Codex CLI) | Your Codex default model |
| Gemini | `gemini` (Gemini CLI) | Your Gemini CLI default model |

Pick a model per chat from the model picker in the chat box, or set the default in **Settings → models**. The picker
can install Codex or Gemini and open their sign-in for you.

## Permissions and approval cards

**Settings → permissions** sets what the AI may do on its own:

| Mode | Meaning |
|---|---|
| **Build freely** (default) | Edits files on its own. Anything riskier, like running a command, comes to you as a card. |
| **Plan only** | Describes what it would do and changes nothing. |
| **Ask for everything** | Every edit and command comes to you as a card first. |

When the AI was not allowed to do something, the chat shows a card with the exact action. **Allow** runs it again with
exactly that one action permitted; **Deny** leaves it. A chat waiting on a card shows *Waiting for you* in the list.

## Memory

- **About you** (`data/memory.md`): short notes every chat reads, like *"likes calm, paper-like designs"*. When you state
  a lasting preference ("remember…", "I always…"), the AI adds a line.
- **Per chat** (`data/memory/<chat>.md`): notes only that chat reads.

Both are editable from the chat's profile and the memory window.

## Routines

Routines are prompts that run on a schedule inside the chat they belong to: **once** at a set time, **every N minutes**,
or **daily** at a time on chosen weekdays. Use them for a morning summary, a weekly clean-up of a widget's data, or a
reminder. You can also run one now.

## Skills

A skill is an instruction you write once ("always write tests", "use our brand colours") and switch on for any chat.
Switched-on skills go with every message of that chat.

## Voice

The microphone dictates into the chat box. **Voice mode** listens, sends when you pause, reads the reply aloud with your
computer's voices, then listens again. On Windows, dictation uses Windows' own voice typing.

## Connected apps

**Apps** (the grid button) connects MCP servers so the AI can use other services: GitHub, Linear, Notion, Stripe and
Slack are one click away, and you can add any other server by URL or command. Sign-ins use the service's own OAuth page
when it has one; tokens are sealed with AES-256-GCM on your computer. Connections can only be changed from the Plane
window itself.

## Quick ask

Tap <kbd>Ctrl</kbd> <kbd>Shift</kbd> anywhere on your desktop (Windows). A small prompt appears by your cursor and rides
along with it until you type. <kbd>Enter</kbd> sends, <kbd>Esc</kbd> puts it away. It answers in a few sentences and
knows your memory notes. It runs in its own chat, *quick ask*.

![The quick-ask prompt](images/quick-ask.png)

## Notifications

When a chat finishes while you're elsewhere, needs your OK, or a chat or routine fails, Plane shows a desktop banner and
plays a soft ping. Clicking the banner opens that chat. Nothing shows for the chat you have open. The taskbar icon blinks
and shows how many chats wait on you.

**Settings → notifications** turns finished-chat banners on or off (approvals and failures always show), turns the
sound on or off, picks one of five pings, and sends a test.

![Notification settings](images/settings-notifications.png)

## Usage

**Settings → usage** shows your real plan limits, read from Claude's and ChatGPT's own usage services (for example
*64% used, weekly limit resets in 16 hours*), and each chat's share of the last 7 days, with the routines that ran in it.
Your sign-in tokens are read on your computer and sent only to the service that issued them.
