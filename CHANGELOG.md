# Changelog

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
