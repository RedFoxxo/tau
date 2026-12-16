# τ tau

τ = 2π. A fast, cohesive terminal workspace for the [pi](https://pi.dev) coding agent.

pi-beautiful-tui and similar packages restyle the frame around the conversation.
Tau starts there and grows into the whole workspace: tool cards, a live dock and
a command palette (see the roadmap).

## v0.1

- **Header:** the brand line, then one card per kind of loaded resource
  (context files, skills, prompts, extensions) with every name in a grid. It
  replaces pi's `[Context] [Skills] …` listing; set `"quietStartup": "header"`
  in `~/.pi/agent/settings.json` so pi hides its own.
- **Footer:** working directory, git branch and session on the left. Run timer,
  model and thinking level, context meter, tokens, cache hit and cost on the
  right. Segments drop by importance as the terminal narrows.
  A second row appears only when there is something to show: extension
  statuses, plus the last run's speed, time to first token, duration and stalls.
- **Editor:** pi's own editor in a closed rounded box. The top border shows
  `provider / model · thinking` (or bash mode). The bottom border is a long
  context bar with a marker where compaction triggers (pi's reserve or
  pi-observational-memory's threshold, whichever comes first) and
  `used / total · %`. Editing, cursor, mouse and IME are untouched.
- **Looks:** `nova` (default: Tau's own OKLCH palette, cyan-to-violet gradient
  frame, pill for the working directory, smooth context meter), plus `calm`,
  `bold` and `mono`, which use your pi theme's colours. Icons: `nerd` (default,
  GitHub Octicons from a Nerd Font), `unicode` or `ascii`.
- **Settings:** `/tau` opens a searchable settings overlay, saved to
  `~/.pi/agent/tau.json`.

## Commands

| Command | Effect |
|---|---|
| `/tau` | Settings overlay |
| `/tau on` · `/tau off` | Enable or restore pi's built-in interface |
| `/tau nova` · `calm` · `bold` · `mono` | Switch look |
| `/tau perf` | Start render timing; run again for a report |
| `/tau perf off` | Stop render timing |

## Speed

Rendering runs on pi's interactive path, so Tau treats every frame as a budget:

1. Components return the **same array** when nothing changed; pi then skips them.
2. The per-token hot path (`message_update`) **only records a timestamp**.
3. Usage totals are **incremental**, never re-summed from the session per frame.
4. Layout is measured on **plain text**; styling is applied last.
5. **No subprocesses or file reads** while rendering. Git branch comes from pi's watcher.
6. A 1 Hz timer runs **only while the agent works**.

`npm run bench` on a 140-column footer:

```
tau footer, unchanged frame (cached)       0.40 µs/render
tau footer, changed every frame (rebuild)  9.22 µs/render
naive footer, 500-message session          7.62 µs/render
```

## Install

```bash
pi install ~/tau            # local path
# or add "/home/you/tau" to "packages" in ~/.pi/agent/settings.json
```

Tau replaces the header, footer and editor. Disable other extensions that do the
same (for example pi-beautiful-tui), because the last one to set them wins. Tau
warns at startup when it detects pi-beautiful-tui.

## Development

```bash
npm run link-pi     # symlink pi's packages from your local pi install (no download)
npm run check       # typecheck + tests
npm run bench       # render benchmark
npm run preview -- nova nerd dark   # print the chrome in real colours, no pi needed
pi --no-extensions -e ~/tau   # try it in isolation
```

Tests use Node's built-in test runner with native TypeScript (Node 22.18+).

## Roadmap

- **v0.2 tool cards:** diffs for edits, bash cards with exit code and duration,
  read previews with syntax highlighting. Collapsed by default, cached by content.
- **v0.3 dock:** todos, background tasks, subagents and memory as live widgets.
- **v0.4 palette:** `ctrl+k` for commands, models, sessions and skills; context
  inspector; session tree browser.
