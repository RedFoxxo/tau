# τ tau 🦊

τ = 2π. A fast, cohesive terminal workspace for the [pi](https://pi.dev) coding agent.

Tau replaces pi's header, footer and editor frame, adds a live dock above the
editor, and makes the transcript easier to read: message headers, Markdown
styling, compact tool rows. It only changes what you see. What the model
receives stays exactly as pi sends it.

## Contents

- [Requirements](#requirements)
- [Install](#install)
- [Recommended pi settings](#recommended-pi-settings)
- [What you see](#what-you-see)
- [Keys and commands](#keys-and-commands)
- [Settings](#settings)
- [Works with](#works-with)
- [Claude subscription limits](#claude-subscription-limits)
- [How Tau touches pi](#how-tau-touches-pi)
- [Speed](#speed)
- [Troubleshooting](#troubleshooting)
- [Development](#development)

## Requirements

- **pi** 1.10 or later, in interactive (TUI) mode. In print or RPC mode Tau
  stays out of the way: it writes nothing to the session and polls nothing.
- **A Nerd Font** for the default icons (for example JetBrainsMono Nerd Font).
  Without one, switch to `unicode` or `ascii` icons in `/tau`.
- **A terminal with Unicode 16 glyphs and true colour** for the bar and
  palette. kitty is the reference. In other terminals the half-height bars may
  look different; the `calm`, `bold` and `mono` looks use your pi theme's
  colours instead of Tau's own palette.

## Install

Tau is a pi package. Install a release from GitHub:

```bash
pi install git:github.com/RedFoxxo/tau@v1.1.1
```

At Mamami, pick the **pi-tau** plugin in the Mamami AI app instead: it
installs Tau and sets the recommended pi settings below.

For development, install your checkout instead (`pi install ~/tau`): pi
then loads Tau straight from that folder.

Restart pi, or run `/reload` in a running pi window. Each pi window loads
Tau when it starts, so `/reload` every open window after an update.

Remove it with `pi remove git:github.com/RedFoxxo/tau` (or the folder you
installed), or switch it off for the moment with `/tau off` (pi's own
interface comes back at once).

Tau replaces the same components as pi-beautiful-tui and similar packages, and
the last one loaded wins. Remove the other one (`pi remove npm:pi-beautiful-tui`).
Tau warns at startup when it finds pi-beautiful-tui.

## Recommended pi settings

These live in `~/.pi/agent/settings.json`. None is required, but each removes
a duplicate or a rough edge:

```jsonc
{
  // pi hides its own [Context] [Skills] … listing; Tau's header shows it as cards.
  "quietStartup": "header",
  // Quitting prints a one-line resume hint instead of the whole transcript.
  "fullscreenExitOutput": "resume-hint",
  // pi-observational-memory: no pop-ups; Tau shows its steps on Ctrl+O.
  "observational-memory": { "showWorkerNotifications": false },
  // Compact a 1M-context model at 600k instead of pi's default (window − 16k).
  "compaction": {
    "modelOverrides": { "anthropic/claude-opus-5-5": { "reserveTokens": 400000 } }
  }
}
```

If you use pi-subagents, turn off its own widgets so the dock is the one place
agents show up. In `~/.pi/agent/extensions/subagent/config.json`:

```json
{ "asyncWidget": false, "fleetView": false, "inlineToolDisplay": "summary" }
```

If you use rpiv-todo, set its `maxWidgetLines` to `0`. The dock shows the list.

## What you see

### Header

The brand line, then one card per kind of loaded resource (context files,
skills, prompts, extensions) with every name in a grid.

### Editor box

pi's own editor in a rounded box with a cyan-to-violet frame, labelled
`provider / model · thinking` (or `bash` in bash mode). Editing, cursor, mouse
and IME are pi's, untouched.

### Footer

Two rows under the box, so the box never jumps:

- **Row 1:** folder and git branch on the left; Claude limits, cost and the
  prompt cache's time left on the right. When a long path or branch doesn't
  fit beside them, the right side moves to its own row. Nothing is dropped.
- **Row 2:** `Ready` / `Waiting` (idle, but agents or jobs still running) /
  `Working` / `Compacting` with a recap of running work
  (`⟳ 2 jobs`, `● 1 server`, `🤖 3 agents`); on the right, the context bar
  with `14% · 141k/1M`.

The **compaction marker** is the bright tick on the context bar. It sits where
compaction will really happen: pi's own point, or pi-observational-memory's
threshold converted from its own estimate to real tokens, whichever comes
first. When that isn't known yet (a new window before its first answer) and
could be either, the marker is hidden rather than drawn in the wrong place.

The **cache flame** counts down the prompt cache's lifetime (5 minutes or 1 hour,
following pi's idle cache warming). It turns amber in the last minute and a
grey snowflake with `cold` once it expired.

Colours have one job each: **cyan** is you and what's active, **violet** the
assistant and its helpers, **mint** okay or alive, **amber** needs your
attention, **pink** something broke. Grey is detail.

### Dock

Everything that comes and goes sits above the box. It takes no space when
there's nothing to show.

- **agents:** running subagents, one row each: the task it was given, what it's
  doing now (`⠋ reading confirm-tools.json`, `⠋ running cargo test`), model,
  time and tokens, in aligned columns. On a narrow screen tokens go first, then
  the model, then the task; the name, what it's doing and its time stay.
- **todos:** the todo list from rpiv-todo, as a progress bar, what's in
  progress and what's next. A finished list shows "all done" for a minute, then
  leaves.
- **running:** background work from pi-background-tasks. Dev servers show a
  green dot and their port while up, vanish when stopped on purpose, and turn
  red only when they crash. Jobs show their running time, then their result for
  a minute.

Alt+V cycles the dock between compact (one line per section), normal (a few
lines and `+n more`) and full (everything).

### Agent inspector (Alt+A)

Every subagent of the session, live and recently finished, in one panel:

- **The list:** status (spinner, ✓, ✗), agent, task, provider, model, thinking
  level, time, context used and cost. A narrow window drops the provider, the
  thinking level, the context bar, then the model.
- **The selected agent:** its task, `provider / model · thinking · window`, and
  one line of numbers (in, out, cached, tools, turns, time, cost).
- **What it did, as steps:** each thinking note, then the tool calls under it
  folded into one line (`▸ 4 commands  fleet.js, rpc.js  ✓`). Failures always
  open with their error. What the agent says reads as text, and its final
  report shows as a short summary (checks, commands, changed files, risks)
  instead of raw JSON. `x` shows every call, `t` hides the thinking.
- **Remote controls:** `s` sends the agent a message (Tab: deliver now or when
  it would finish), `D` stops it after a confirmation. Tau only asks;
  pi-subagents does it, and its answer shows in the panel.

The steps come from each agent's own pi session file, read as it grows.
### Transcript

- **Headers:** `you · 18:19` above your messages, `claude · 18:19 · 12.4s`
  above each answer (with the model's brand icon).
- **Markdown:** headings with an accent bar, Note/Warning/Tip callouts, inline
  code chips, code blocks with a neutral background and a language label.
- **Tool rows:** one compact row per tool call, with a per-tool icon, the
  command, and the status on the right (`✓ 3ms · 22 lines`). Consecutive calls
  are drawn together. Click a row to open its output right under it; Ctrl+O
  opens all of them.
- **Compaction:** pi's compaction block becomes a quiet divider line. Click it,
  or press Ctrl+O, to read the summary.
- **Memory:** pi-observational-memory's steps are hidden in the chat; with Ctrl+O
  each answer's header lists what was saved. Its warnings and errors stay
  visible.
- **Thinking:** shown by default; `/tau` → Chat: thinking hides it (pi's Ctrl+T
  collapses it to a label instead).

## Keys and commands

| Key or command | Effect |
|---|---|
| `Alt+V` | Dock size: compact → normal → full |
| `Alt+A` | Agent inspector: every subagent, its numbers and steps; steer and stop |
| `Ctrl+O` | Expand or collapse tool output, compaction summary and memory steps |
| click a tool row | Expand or collapse that row only |
| `Esc Esc` | Stop the answer (one Esc when the setting is off) |
| `/tau` | Settings |
| `/tau keys` | This list, in pi |
| `/tau on` · `/tau off` | Switch Tau on, or back to pi's own interface |
| `/tau nova` · `calm` · `bold` · `mono` | Switch the look |
| `/tau perf` · `/tau perf off` | Start render timing (run again for a report) · stop it |
| `/hotkeys` | All of pi's keys, Tau's under "Extensions" |

`Ctrl+O` is pi's default for expanding; `/tau keys` shows whatever you bound to
`app.tools.expand`. On Windows and WSL pi binds `Alt+V` to pasting an image
(`app.clipboard.pasteImage`), which clashes with the dock size key there. Tau
registers it anyway; rebind one of them in pi's `keybindings.json`.

## Settings

`/tau` opens a searchable settings panel. Changes save to `~/.pi/agent/tau.json`,
and only values that differ from the defaults are written, so new defaults
reach you.

| Setting | Values | Default |
|---|---|---|
| Tau interface | on, off | on |
| Look | nova, calm, bold, mono | nova |
| Icons | nerd, unicode, ascii | nerd |
| Header | tau (cards), pi (pi's own), none | tau |
| Dock: size | compact, normal, full | normal |
| Chat: thinking | on, off | on |
| Editor: model and thinking | on, off | on |
| Editor: Esc twice to stop | on, off | on |
| Footer: Working directory, Git branch, Session name, Context bar, Cost, Cache expiry | on, off | on |

## Works with

Tau reads these extensions when they're loaded and stays quiet when they're not:

| Extension | What Tau shows | How it reads it |
|---|---|---|
| pi-background-tasks | Jobs and servers in the dock and footer | Its host interface |
| rpiv-todo | The todo list in the dock | Its session entries and tool results |
| pi-subagents | Running agents in the dock, the Alt+A inspector | Its event-bus RPC (`status`, `cost`, `steer`, `stop`, `interrupt`), the `subagent` tool's progress, each child's pi session file |
| pi-observational-memory | Memory steps on Ctrl+O, the compaction marker | Its session entries and settings |

## Claude subscription limits

When the current model runs on a Claude subscription login (OAuth), the footer
shows how much of the 5-hour and 7-day windows is used: `5h 35% · 7d 35%`.
The numbers turn amber at 80% and pink at 95%, with the time to the reset once
a window is nearly full.

- **From your answers.** Every Claude answer carries its account's limits in
  its response headers, so the numbers update with each answer at no extra
  cost. Readings are kept per account (the `anthropic-organization-id` header),
  so a second login, such as the one the memory extension uses, never mixes in.
- **Shared between windows.** All pi windows share the last reading through
  `~/.pi/agent/tau-usage.json`, so a new or reloaded window shows it at once.
- **A fallback request.** Only when no window has a reading from the last
  5 minutes does Tau ask `api.anthropic.com/api/oauth/usage` (the endpoint
  Claude Code's `/usage` reads) with your login's token. It's rate-limited:
  after a 429 every window pauses, and the last reading stays on screen.

Both sources are undocumented by Anthropic and read defensively: anything
unexpected means no reading, never an error. The token is never logged or
stored by Tau.

## How Tau touches pi

Most of Tau uses pi's extension API: custom header, footer and editor, widgets,
Markdown transformers, tool and entry renderers, shortcuts, commands and
events. Three things have no API, so Tau reaches into pi's internals, each
guarded so that pi's own behaviour returns if pi changes them:

- **The compaction block** (`CompactionSummaryMessageComponent`). Its drawing is
  swapped for the divider line. With Tau off or unloaded, pi draws its panel.
- **Scrolling when a tool row opens** (`getPrimaryScrollView`). In pi's
  fullscreen view the bottom stays pinned, so a row in the upper half would
  seem to open upwards. Tau pauses the follow so the row stays put; pi then
  shows its "Jump to latest message". pi's public `scrollBy` can't pause the
  follow while the view is at the end, so the private call stays.
- **The system prompt** (`ctx.getSystemPrompt()`). The startup header lists the
  context files (AGENTS.md and the like) by reading the `path="…"` attributes
  the prompt embeds, plus the `SYSTEM.md` / `APPEND_SYSTEM.md` files that exist.
  pi offers no list of them at session start. A prompt without such
  attributes just lists fewer files.

Tau also reads other packages' private formats, listed under *Works with*:
rpiv-todo's `todo` tool and `rpiv-todo-state` entries, and
pi-observational-memory's `om.*` session entries (Tau registers entry renderers
for them to fold them into the answer header), its settings key and its
commands and tools.

Tau saves two custom entries per answer in your session file: `tau.turn`
(the answer header's start time and model, written before the first assistant
message) and `tau.turn.end` (its duration). They are not sent to the model and
are shown only by Tau. Nothing is written in print, RPC or subagent runs.
If another extension has set its own editor, Tau keeps that editor and warns.

pi also has fixed behaviour Tau can't change: an empty line above every tool
row group and custom entry, the "Session compacted N times" note after a
reload, and the blue background of your messages (your pi theme's
`userMessageBg`).

## Speed

Rendering runs on pi's interactive path, so Tau treats every frame as a budget:

1. The footer, dock and header return the **same array** when nothing changed;
   pi then skips them. The editor and tool rows are rebuilt per frame (they
   follow the cursor, the clock and the group they belong to).
2. The per-token hot path (`message_update`) **only records a timestamp**.
3. Usage totals are **incremental**, never re-summed from the session per frame.
4. Layout is measured on **plain text**; styling is applied last.
5. **No subprocesses or file reads** while rendering the footer. The git
   branch comes from pi's watcher. (The dock reads a running subagent's session
   file when its data changes.)
6. A 1 Hz timer runs **only while something is running** (4 Hz while the
   Waiting dot breathes).
7. The provider stream handler exists **only while a response waits** for it,
   so pi emits no extra event per streamed chunk.

`npm run bench` on a 140-column footer:

```
tau footer, unchanged frame (cached)           0.35 µs/render
tau footer, changed every frame (rebuild)     11.33 µs/render
naive footer, 500-message session              6.67 µs/render
```

## Troubleshooting

- **Boxes or question marks instead of icons:** no Nerd Font. Install one, or
  `/tau` → Icons → unicode.
- **A change doesn't show:** `/reload` the pi window. Each window keeps the Tau
  code it started with.
- **No Claude limits:** the model isn't on a subscription login (API keys have
  no limits to show), or the usage endpoint is pausing after a 429. The next
  answer brings them back.
- **Header, footer or editor look like another package's:** another extension
  replaces them too. Remove it, or `/tau off`.
- **Something looks wrong:** `/tau off` brings pi's own interface back at once.
  Please report what you saw.

## Development

Clone the repository first: `link-pi`, `bench` and `preview` are development
scripts and are not part of the installed package. `npm install` brings
TypeScript, the Node types and pi's packages (for their types only; pi loads
Tau with its own copies). To typecheck against your local pi instead, run
`link-pi` after it.

```bash
npm install         # typescript, @types/node, pi's packages for types
npm run link-pi     # optional: symlink pi's packages from your local pi install
npm run check       # typecheck + tests
npm run bench       # render benchmark
npm run preview -- nova nerd dark   # print the chrome in real colours, no pi needed
pi --no-extensions -e ~/tau         # try it in isolation
```

Tests use Node's built-in test runner with native TypeScript (Node 22.18+).
Node runs TypeScript by stripping types, so constructor parameter properties
and other TypeScript-only runtime syntax are not allowed.

Layout: `src/tau.ts` wires everything to pi; `src/core` holds pure logic
(config, layout, context math); `src/integrations` reads other extensions and
Anthropic's limits; `src/ui` draws. Visual changes are checked in a real kitty
window, not only by tests.

## License

MIT
