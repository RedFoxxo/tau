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

import { barCells, type Cell } from "../core/context.ts";
import type { Level } from "../core/format.ts";
import type { Kit } from "./design.ts";

const BAND = "\u{1CD33}"; // BLOCK OCTANT-3456: the middle half of the cell
// A half-filled cell is drawn whole: a half-width band would leave an empty
// gap before the track, which reads as a break in a band this thick.
const GLYPH: Record<Cell, string> = { full: BAND, half: BAND, empty: BAND, marker: "┃" };
const ASCII: Record<Cell, string> = { full: "=", half: "-", empty: ".", marker: "|" };

export interface Bar {
	readonly plain: string;
	readonly styled: string;
}

export function slimBar(kit: Kit, percent: number, cells: number, level: Level, markerPercent?: number, endGap = 0): Bar {
	const { fx, paint } = kit;
	const layout = barCells(percent, cells, markerPercent, endGap);
	const glyphs = kit.lines.h === "-" ? ASCII : GLYPH;
	const plain = layout.map((c) => glyphs[c]).join("");

	const filled = layout.filter((c) => c === "full" || c === "half").length;
	const ramp = fx ? fx.ramp(Math.max(2, filled), fx.palette.cyan, levelColor(kit, level)) : undefined;
	const track = fx ? (t: string) => fx.fg(fx.palette.track, t) : paint.dim;
	// A landmark, not a warning: amber is kept for "act now".
	const marker = fx ? (t: string) => fx.fg(fx.palette.glow, t) : paint.text;
	const fill = paint.level(level);

	let styled = "";
	let i = 0;
	for (const cell of layout) {
		const g = glyphs[cell];
		if (cell === "marker") styled += marker(g);
		else if (cell === "empty") styled += track(g);
		else styled += fx && ramp ? fx.paintRamp(g, ramp, i++) : fill(g);
	}
	return { plain, styled };
}

function levelColor(kit: Kit, level: Level) {
	const p = kit.fx!.palette;
	return level === "ok" ? p.violet : level === "warn" ? p.amber : p.pink;
}
