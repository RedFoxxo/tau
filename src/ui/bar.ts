// The progress bar shared by the context bar and the todo progress:
//
//   𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳𜴳┃𜴳𜴳𜴳𜴳𜴳𜴳
//   └ fill: cyan → violet ┘ └ dim track ┘ amber marker
//
// A band half a cell tall, centred in the line (same space above and below),
// so it reads clearly without sitting on the bottom like ▆. Kitty draws octant
// U+1CD33 itself, so cells join seamlessly.
//
// The same gradient as the editor box, so the bar belongs to it. The fill's end
// shifts to amber and pink as the level rises; the track stays quiet.

import { colorToOklch, oklchColor } from "@earendil-works/pi-tui";
import { barCells, type Cell } from "../core/context.ts";
import type { Level } from "../core/format.ts";
import type { Kit } from "./design.ts";

const BAND = "\u{1CD33}"; // BLOCK OCTANT-3456: the middle half of the cell
/** How far the in-progress cells fade from the fill's last colour towards the track. */
const ACTIVE_FADE = 0.5;
// A half-filled cell is drawn whole: a half-width band would leave an empty
// gap before the track, which reads as a break in a band this thick.
const GLYPH: Record<Cell, string> = { full: BAND, half: BAND, empty: BAND, marker: "┃" };
const ASCII: Record<Cell, string> = { full: "=", half: "-", empty: ".", marker: "|" };

export interface Bar {
	readonly plain: string;
	readonly styled: string;
}

export function slimBar(kit: Kit, percent: number, cells: number, level: Level, markerPercent?: number, endGap = 0): Bar {
	const { fx } = kit;
	const layout = barCells(percent, cells, markerPercent, endGap);
	const glyphs = kit.lines.h === "-" ? ASCII : GLYPH;
	const plain = layout.map((c) => glyphs[c]).join("");

	const filled = layout.filter((c) => c === "full" || c === "half").length;
	const ramp = fx.ramp(Math.max(2, filled), fx.palette.cyan, levelColor(kit, level));
	const track = (t: string) => fx.fg(fx.palette.track, t);
	// A landmark, not a warning: amber is kept for "act now".
	const marker = (t: string) => fx.fg(fx.palette.glow, t);

	let styled = "";
	let i = 0;
	for (const cell of layout) {
		const g = glyphs[cell];
		if (cell === "marker") styled += marker(g);
		else if (cell === "empty") styled += track(g);
		else styled += fx.paintRamp(g, ramp, i++);
	}
	return { plain, styled };
}

/**
 * The todo bar: what is done in the fill's gradient, what is in progress in
 * one still, bright colour, then the track for what is left.
 *
 *   =========~~.........   8 done · 1 in progress · 8 left, in 20 cells (ascii)
 *
 * Started or finished work always gets a cell, even 1 of 40, and the
 * in-progress cells are never pushed off the end.
 */
export function todoBar(kit: Kit, counts: { readonly done: number; readonly active: number; readonly total: number }, cells: number): Bar {
	const { fx } = kit;
	const { done, active, total } = counts;
	const cellsFor = (n: number) => (n <= 0 || total <= 0 ? 0 : Math.max(1, Math.round((n / total) * cells)));
	const activeCells = Math.min(cells, cellsFor(active));
	const doneCells = Math.min(cells - activeCells, cellsFor(done));
	const ascii = kit.lines.h === "-";
	const glyph = (kind: "done" | "active" | "left") => (ascii ? { done: "=", active: "~", left: "." }[kind] : BAND);
	const doneText = glyph("done").repeat(doneCells);
	const activeText = glyph("active").repeat(activeCells);
	const leftText = glyph("left").repeat(Math.max(0, cells - doneCells - activeCells));
	const ramp = fx.ramp(Math.max(2, doneCells), fx.palette.cyan, fx.palette.violet);
	// In progress: the fill's last colour, half faded towards the track (same hue), so it reads
	// as "partly filled" next to the done cells instead of a pale band of its own.
	const { l, c, h } = colorToOklch(fx.palette.violet);
	const half = oklchColor(l + (colorToOklch(fx.palette.track).l - l) * ACTIVE_FADE, c * (1 - ACTIVE_FADE / 2), h);
	return {
		plain: doneText + activeText + leftText,
		styled: `${doneCells > 0 ? fx.paintRamp(doneText, ramp, 0) : ""}${activeCells > 0 ? fx.fg(half, activeText) : ""}${leftText ? fx.fg(fx.palette.track, leftText) : ""}`,
	};
}

function levelColor(kit: Kit, level: Level) {
	const p = kit.fx.palette;
	return level === "ok" ? p.violet : level === "warn" ? p.amber : p.pink;
}
