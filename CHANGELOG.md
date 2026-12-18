# Changelog

## [Unreleased]

## [1.3.2] - 2026-12-18

### Fixed

- The Waiting dot breathes smoothly: the footer redraws every 75 ms while
  waiting, like the working spinner, instead of 4 times a second.

## [1.3.1] - 2026-12-18

### Changed

- The todo bar's in-progress cells are the theme's mid grey: neutral between
  the coloured done cells and the empty track.

## [1.3.0] - 2026-12-18

### Changed

- Full dock size folds the finished todos into one line (`✓ 13 done`) and
  lists only the open ones, so a long session's checklist stays short.
- The in-progress cells of the todo bar continue the bar's own colour, half
  faded, instead of a pale band.

## [1.2.1] - 2026-12-18

### Fixed

- A running tool's icon breathes calmly in its own colour (full to dimmer and
  back, 3 s like the Waiting dot) instead of blinking fast between near-black
  and cyan, and starts the moment its row appears rather than once pi runs the
  tool.

## [1.2.0] - 2026-12-18

Themes, a dock that says what is going on, and subagents that report
properly.

Themes.

- 19 themes, each with a dark and a light half: Tau's own neon ones (nova,
  synthwave, vapor, aurora, ember, glacier), ports of Tokyo Night, Catppuccin,
  Dracula, Nord, Gruvbox, Rosé Pine, Kanagawa, Everforest, One and Solarized,
  the quiet fog and sage, and High Contrast (WCAG AAA). Switch with
  `/tau <name>` or Theme in `/tau`; see [docs/themes.md](docs/themes.md).
- A theme now colours the chat too: Tau ships a matching pi theme for each
  (`tau-<name>-dark`, `tau-<name>-light`) and sets pi's theme to the pair, so
  pi follows the terminal's appearance. This replaces your own pi theme (Tau
  names the old one the first time); turn off "Theme: pi's colours too" to
  keep yours.
- Every theme keeps nova's colour jobs apart (you and what's active, the
  assistant, okay, needs you, broke); a test keeps it that way.
- Removed: the `calm`, `bold` and `mono` looks. A `tau.json` that names one
  falls back to nova with a warning.

Dock and chat.

- The todo bar shows what is done, in progress and left, with
  `8/17 · 1 active` beside it. Normal size says what it hides
  (`+6 more · 8 done`, `alt+v all`); full size is the whole checklist in
  order, done ones ticked. An open list with nothing in progress says so
  (`nothing in progress`, or `waiting on 6 agents`).
- A running tool's icon pulses, so a row that is working reads apart from one
  that waits.
- pi-subagents' notices in the chat ("worker needs attention", results,
  supervisor asks) are compact Tau rows instead of padded bands; click or
  Ctrl+O shows their text. Tau reuses pi-subagents' own parsing and falls back
  to its block on anything unexpected.

Subagents.

- Workers of a background workflow (for example `workflow: "parallel"`) show
  what they are doing in the dock, and their steps and cost in the Alt+A
  inspector. Tau now finds each lane's own run and session file through the
  run's `status.json`, instead of "thinking…" and "no cost reported".

Docs.

- The README has Tau's own icons, reads more easily, and lists under "Works
  with" only the extensions Tau really reads.

## [1.1.1] - 2026-12-18

Fixes from a review against pi 1.10.

- Security: control codes in model-written text (tool arguments, todo
  subjects, background task names, memory items) are removed before drawing,
  so a prompt-injected escape sequence can't reach the terminal.
- Print, RPC and subagent runs: Tau no longer writes `tau.turn` entries to the
  session or polls the usage endpoint there.
- The footer cost counts what pi's own footer counts: `usage` entries (cache
  warming, `pi.appendUsage`), tool results with usage (subagents) and
  compaction and branch summaries.
- Repeated messages ("continue") show their own send time.
- `/tree` navigation regroups the tool rows of the new branch; a compaction
  re-measures the context overhead; finished background jobs leave the dock on
  time; the limit reset countdown moves by the minute.
- Limit windows keep their own reading time, so an older window can't overwrite
  a fresher one.
- Speed: pi no longer emits an async event per streamed chunk for Tau; closed
  code blocks are not highlighted again on every chunk; the Waiting dot redraws
  at 4 fps instead of 12.5; hidden footer segments no longer cost per-chunk work;
  subagent logs keep capped copies of long texts.
- Alt+A without the inspector falls back to `/subagents-fleet` only when
  pi-subagents is loaded. Another extension's editor is kept, with a warning.
- `/tau keys` shows your expand key.
- A fresh clone checks itself: `npm install && npm run check` brings
  TypeScript, the Node types and pi's packages as devDependencies, and CI runs
  it on every push. The package has repository metadata.
- README: the three pi internals Tau uses, the entries it saves, the Alt+V
  clash on Windows and WSL.

## [1.1.0] - 2026-12-17

See what your agents are doing: Tau's own agent inspector, richer agent rows
in the dock, a Waiting state and a spinning comet while working.

- Agent inspector on Alt+A, Tau's own in place of pi-subagents' fleet view:
  every subagent of the session with its status, task, provider, model,
  thinking, time, context and cost in aligned columns; the selected one's
  numbers on one line; what it did told as steps (thinking notes, tool calls
  folded per step, failures always open, its final report as a summary).
  Steer (now or when it would finish) and stop go through pi-subagents' RPC.
- Dock rows for running agents say what each one does: its task, what it is
  doing now (`⠋ reading confirm-tools.json`), model, time and tokens, in
  columns that give way on narrow screens (tokens, then model, then task).
- The fleet behind both reads pi-subagents' public surfaces only: the
  `subagent` tool's progress, `status` and `cost` over its RPC, and each
  child's pi session file, read incrementally. A background child's session
  file falls back to the folder pi-subagents 0.90 writes it to, checked to
  stay inside the session's own folder.

- Waiting: when the main agent is idle but subagents or background jobs are
  still running, the status says Waiting instead of Ready, with the dot
  breathing slowly from dim to violet (3 s). Dev servers don't count: they run
  on purpose. Ready keeps its still green dot.
- Working and Compacting spin again: a four-dot braille comet chases round a
  ring two cells wide (about the folder icon's size) in place of the dot,
  slowly drifting cyan to violet (amber for Compacting), so a busy Tau is
  obvious at a glance. Ready keeps the still green dot. Without Nerd icons the
  comet is one cell (⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏) so the word stays under the path. pi's own
  working indicator uses the same comet in the nova look.

## [1.0.0] - 2026-12-16

First public release, at https://github.com/RedFoxxo/tau.

- README rewritten: install, recommended pi settings, everything on screen,
  keys, settings, companion extensions, limits, and where Tau reaches into pi.
- Dock above the editor box for background tasks and extension statuses; the
  footer is fixed at two rows so the box never moves.
- Background tasks through pi-background-tasks' host interface, with a recap
  in the footer.
  Dev servers count as services: shown with their port while up, gone when
  stopped on purpose, red only when they crash. Jobs show their result for a
  minute; anything stopped on purpose leaves at once. The row is "running".
- The cache countdown follows pi's idle cache warming.
- Todos from rpiv-todo in the dock: a progress line, what is in progress, the
  next ones (rpiv-todo's own overlay is switched off with maxWidgetLines 0).
  A finished list shows "all done" for a minute, then leaves the dock.
- Modern working line: a breathing dot and light sweeping across "Working".
  Ready, Working and Compacting share the same dot (only its colour changes)
  and line up under the path.
- Gradient context bar, matching the editor box: a half-height band centred
  in the line (octant U+1CD33, drawn by kitty), shared with the todo progress.
- Cache shows a flame with the time left, then a snowflake when it went cold;
  both grey like the other numbers, amber in the last minute (Octicons flame).
- Running subagents in the dock ("agents": role, goal, time, tokens), read from
  pi-subagents' event-bus RPC and refreshed on its change events; its own
  async widget and FleetView can be switched off.
- Dock size: compact (one line per section), normal (a few lines and
  "+n more") or full (everything), for agents, todos and tasks alike. Alt+V
  cycles it, /tau sets it, and tau.json remembers it ("dockSize"). Alt+A opens
  pi-subagents' live inspector (/subagents-fleet).
- /tau keys: a cheatsheet of Tau's keys and commands (pi's /hotkeys lists the
  keys too, under "Extensions").
- Footer row 1 splits before dropping anything: a long path or branch moves
  limits, cost and cache to a right-aligned row of their own (three rows).
- /tau drops dismissed settings (spinner/context bar in the box, footer model,
  status line, details row, extension statuses); they keep their defaults.
- Claude limits update live from every answer's headers, sorted by account
  (organisation), so a second login never mixes in; the usage endpoint is only
  asked when no window has a reading from the last 5 minutes.
- Claude limits are shared by all pi windows through ~/.pi/agent/tau-usage.json:
  one window asks the usage endpoint, all show the reading, a reload shows the
  last one at once, and a 429 pauses every window instead of hiding the limits.
- pi's compaction block is drawn as a quiet divider ("compacted · 728k tokens ·
  18:18 ─── ctrl+o to read"); expanded, the summary sits indented below it.
- /tau "Chat: thinking" shows or hides the model's thinking (display only;
  pi's Ctrl+T still collapses it).
- Claude subscription limits next to the cost: "5h 34% · 7d 61%", amber from
  80 %, red from 95 %, with the time to reset once nearly full, for the
  current model's login. Undocumented and read defensively.
- Esc twice to stop while the agent works (setting: Editor: Esc twice to stop).
- Readable transcript: a "you · 13:31" header in the user's block and a
  "claude · 13:31 · 4.2s" header above each answer; headings with an accent
  bar, Note/Warning/Tip callouts, inline code chips and solid code blocks with
  a language label (display only: a Markdown transformer); tool calls as one
  compact row with the status on the right, output on Ctrl+O.
- Observational memory steps are debug detail: nothing in the chat; with
  pi's expand key (Ctrl+O) each answer's header lists its steps and what was
  saved. Reads pi-observational-memory's session entries; its pop-ups are
  switched off with showWorkerNotifications: false.

## [0.3.0]

- Footer rewritten in plain words: a context bar with an amber marker at the
  compaction point, session numbers and the last reply.
- Context shows once: the box border bar is now opt-in.
- Settings save only what differs from the defaults, so new defaults apply.
- Footer compacted to one main row; tokens, cache hit and last reply are opt-in.
- Prompt-cache expiry countdown (5 min / 1 h), restored from the session.
- Compaction marker always visible and never in the last cells of the bar.
- Model brand icons (Claude, OpenAI, Google, Copilot) and wider icon spacing.
- Blank line between the main row and extension statuses.

## [0.2.0]

- nova look: OKLCH palette, gradient editor frame, pill for the working directory.
- Editor in a closed box with `provider / model · thinking` and a context bar
  with the compaction marker in the bottom border.
- Startup cards with every context file, skill, prompt and extension in a grid.
- Octicons as the Nerd Font icon set.
- `/tau` settings drawn as a solid panel.

## [0.1.0]

- Header, footer and editor frame with `calm`, `bold` and `mono` looks.
- Footer with priority-based layout, context meter, tokens, cache hit, cost,
  live run timer, extension statuses and last-run telemetry.
- `/tau` settings overlay, `/tau perf` render timing.
