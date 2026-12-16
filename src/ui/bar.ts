// The slim progress line shared by the context bar and the todo progress:
//
//   ━━━━━━━━━━━━━━━━╸━━━━━━━━━┃━━━━━━
//   └ fill: cyan → violet ┘ └ dim track ┘ amber marker
//
// The same gradient as the editor box, so the bar belongs to it. The fill's end
// shifts to amber and pink as the level rises; the track stays quiet.

import { barCells, type Cell } from "../core/context.ts";
import type { Level } from "../core/format.ts";
import type { Kit } from "./design.ts";

const GLYPH: Record<Cell, string> = { full: "━", half: "╸", empty: "━", marker: "┃" };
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
	const marker = fx ? (t: string) => fx.fg(fx.palette.amber, t) : paint.warning;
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
