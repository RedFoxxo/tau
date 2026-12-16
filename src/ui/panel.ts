// Panel: a filled, rounded box for overlays (settings now, palette later).
//
//   ╭─ τ tau · settings ─────────────╮
//   │                                │
//   │  content on a solid background │
//   │                                │
//   ╰────────────────────────────────╯
//
// Every content line is padded to the full inner width and painted on the panel
// background, so nothing behind the overlay shows through. Resets inside the
// content would end the background early, so the background is re-applied after them.

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { Kit } from "./design.ts";

const PAD = 2;
const FULL_RESET = /\x1b\[0?m/g;
const BG_RESET = /\x1b\[49m/g;

export interface PanelOptions {
	/** Blank rows above and below the content. Default 1. */
	readonly padY?: number;
	/** "solid" fills the background and uses the accent border; "quiet" is unfilled with a dim border. */
	readonly tone?: "solid" | "quiet";
}

export function renderPanel(
	content: readonly string[],
	width: number,
	title: string,
	kit: Kit,
	theme: Theme,
	options: PanelOptions = {},
): string[] {
	const { box, h } = kit.lines;
	if (width < 8) return content.map((l) => truncateToWidth(l, width));

	const fx = kit.fx;
	const quiet = options.tone === "quiet";
	const bg = quiet ? "" : fx ? fx.bgAnsi(fx.palette.panelBg) : theme.getBgAnsi("customMessageBg");
	const ramp = fx && !quiet ? fx.ramp(width, fx.palette.cyan, fx.palette.violet) : undefined;
	const rule = (text: string, col: number) =>
		quiet
			? fx
				? fx.fg(fx.palette.track, text)
				: theme.fg("borderMuted", text)
			: fx && ramp
				? fx.paintRamp(text, ramp, col)
				: theme.fg("borderAccent", text);

	const inner = width - 2;
	const textWidth = inner - PAD * 2;
	const fill = (line: string) => {
		const cut = truncateToWidth(line, textWidth, "…");
		const padded = " ".repeat(PAD) + cut + " ".repeat(Math.max(0, textWidth - visibleWidth(cut))) + " ".repeat(PAD);
		if (!bg) return padded;
		return bg + padded.replace(FULL_RESET, (m) => m + bg).replace(BG_RESET, (m) => m + bg) + "\x1b[49m";
	};

	const titleText = title ? ` ${title} ` : "";
	const titleWidth = visibleWidth(titleText);
	const topFill = Math.max(0, inner - 1 - titleWidth);
	const top =
		titleWidth > 0 && topFill > 0
			? rule(box.tl + h, 0) + (quiet ? titleText : theme.bold(titleText)) + rule(h.repeat(topFill) + box.tr, 2 + titleWidth)
			: rule(box.tl + h.repeat(inner) + box.tr, 0);

	const left = rule(box.v, 0);
	const right = rule(box.v, width - 1);
	const pad = Array.from({ length: options.padY ?? 1 }, () => "");
	const body = [...pad, ...content, ...pad].map((line) => left + fill(line) + right);
	const bottom = rule(box.bl + h.repeat(inner) + box.br, 0);
	return [top, ...body, bottom];
}
