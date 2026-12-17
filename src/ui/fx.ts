// Effects for the nova look: an OKLCH palette, cached colour ramps, gradients
// and rounded pills. All ANSI prefixes are computed once per (colours, width)
// and reused, so painting a gradient is one array lookup per character.

import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import {
	backgroundAnsi,
	foregroundAnsi,
	mixColors,
	oklchColor,
	type Color,
	type TerminalColorMode,
} from "@earendil-works/pi-tui";

export interface Palette {
	readonly cyan: Color;
	readonly violet: Color;
	readonly mint: Color;
	readonly amber: Color;
	readonly pink: Color;
	readonly slate: Color;
	readonly dim: Color;
	readonly track: Color;
	readonly pillBg: Color;
	readonly pillFg: Color;
	readonly panelBg: Color;
	/** Code blocks and inline code chips in the transcript. */
	readonly codeBg: Color;
	/** The brightest point of the shimmer. */
	readonly glow: Color;
}

const DARK: Palette = {
	cyan: oklchColor(0.82, 0.12, 205),
	violet: oklchColor(0.7, 0.18, 295),
	mint: oklchColor(0.84, 0.13, 165),
	amber: oklchColor(0.83, 0.14, 80),
	pink: oklchColor(0.7, 0.19, 355),
	slate: oklchColor(0.74, 0.03, 265),
	dim: oklchColor(0.54, 0.04, 270),
	track: oklchColor(0.38, 0.03, 270),
	pillBg: oklchColor(0.32, 0.06, 275),
	pillFg: oklchColor(0.9, 0.05, 230),
	panelBg: oklchColor(0.21, 0.03, 275),
	codeBg: oklchColor(0.3, 0.006, 260), // neutral grey: never mistaken for the user's blue block
	glow: oklchColor(0.97, 0.04, 220),
};

const LIGHT: Palette = {
	cyan: oklchColor(0.56, 0.12, 215),
	violet: oklchColor(0.5, 0.2, 295),
	mint: oklchColor(0.56, 0.13, 165),
	amber: oklchColor(0.62, 0.14, 70),
	pink: oklchColor(0.55, 0.2, 355),
	slate: oklchColor(0.46, 0.03, 265),
	dim: oklchColor(0.62, 0.03, 270),
	track: oklchColor(0.86, 0.02, 270),
	pillBg: oklchColor(0.9, 0.04, 275),
	pillFg: oklchColor(0.32, 0.06, 275),
	panelBg: oklchColor(0.96, 0.015, 275),
	codeBg: oklchColor(0.93, 0.006, 260),
	glow: oklchColor(0.35, 0.12, 270),
};

const FG_RESET = "\x1b[39m";
const BG_RESET = "\x1b[49m";
export const PILL_LEFT = "\ue0b6";
export const PILL_RIGHT = "\ue0b4";
const MAX_RAMPS = 64;
const SHIMMER_WIDTH = 3;
const SHIMMER_LEVELS = 6;
const PULSE_LEVELS = 8;
const PULSE_PERIOD = 16;

export class Fx {
	readonly palette: Palette;
	private readonly theme: Theme;
	private readonly mode: TerminalColorMode;
	private readonly ramps = new Map<string, readonly string[]>();
	private readonly fgCache = new Map<Color, string>();

	constructor(theme: Theme) {
		this.theme = theme;
		this.mode = theme.getColorMode();
		this.palette = theme.appearance === "light" ? LIGHT : DARK;
	}

	/** The concrete colour behind one of pi's theme tokens, e.g. a thinking level. */
	token(name: ThemeColor): Color {
		return this.theme.colors[name];
	}

	fg(color: Color, text: string): string {
		let prefix = this.fgCache.get(color);
		if (prefix === undefined) {
			prefix = foregroundAnsi(color, this.mode);
			this.fgCache.set(color, prefix);
		}
		return `${prefix}${text}${FG_RESET}`;
	}

	/** `n` foreground prefixes blending `from` into `to`, cached. */
	levels(from: Color, to: Color, n: number): readonly string[] {
		return this.ramp(n, from, to);
	}

	/**
	 * A highlight sweeping across `text`, one step per frame: each character is
	 * lit by its distance to a moving point, so the word seems to catch the light.
	 */
	shimmer(text: string, frame: number, base: Color, highlight: Color): string {
		const levels = this.levels(base, highlight, SHIMMER_LEVELS);
		const chars = Array.from(text);
		const span = chars.length + SHIMMER_WIDTH * 2;
		const pos = (frame % span) - SHIMMER_WIDTH;
		let out = "";
		let last = "";
		for (let i = 0; i < chars.length; i++) {
			const d = Math.abs(i - pos);
			const idx = d >= SHIMMER_WIDTH ? 0 : Math.round((1 - d / SHIMMER_WIDTH) * (SHIMMER_LEVELS - 1));
			const prefix = levels[idx] ?? "";
			out += prefix === last ? chars[i] : prefix + chars[i];
			last = prefix;
		}
		return out + FG_RESET;
	}

	/** A glyph breathing between two colours over `period` frames, in `steps` shades (more = smoother). */
	pulse(glyph: string, frame: number, from: Color, to: Color, period = PULSE_PERIOD, steps = PULSE_LEVELS): string {
		const levels = this.levels(from, to, steps);
		const phase = (1 - Math.cos((2 * Math.PI * (frame % period)) / period)) / 2;
		return `${levels[Math.round(phase * (steps - 1))] ?? ""}${glyph}${FG_RESET}`;
	}

	/** Background ANSI prefix for a colour. */
	bgAnsi(color: Color): string {
		return backgroundAnsi(color, this.mode);
	}

	/** One foreground prefix per column, blending `from` into `to` across `width`. */
	ramp(width: number, from: Color, to: Color): readonly string[] {
		const key = `${width}|${colorKey(from)}|${colorKey(to)}`;
		let ramp = this.ramps.get(key);
		if (!ramp) {
			if (this.ramps.size >= MAX_RAMPS) this.ramps.clear();
			const out: string[] = new Array(Math.max(0, width));
			for (let i = 0; i < width; i++) {
				const t = width <= 1 ? 0 : i / (width - 1);
				out[i] = foregroundAnsi(mixColors(from, to, t), this.mode);
			}
			ramp = out;
			this.ramps.set(key, ramp);
		}
		return ramp;
	}

	/** Paints each character of `text` with the ramp colour at its column. */
	paintRamp(text: string, ramp: readonly string[], startCol: number): string {
		let out = "";
		let col = startCol;
		let last = "";
		for (const ch of text) {
			const prefix = ramp[Math.min(ramp.length - 1, Math.max(0, col))] ?? "";
			out += prefix === last ? ch : prefix + ch;
			last = prefix;
			col++;
		}
		return out + FG_RESET;
	}

	gradient(text: string, from: Color, to: Color): string {
		const chars = Array.from(text);
		return this.paintRamp(text, this.ramp(chars.length, from, to), 0);
	}

	/** Rounded pill: caps in the pill colour, inner text on the pill background. */
	pill(inner: string, bg: Color = this.palette.pillBg, fg: Color = this.palette.pillFg): string {
		const bgAnsi = backgroundAnsi(bg, this.mode);
		return `${this.fg(bg, PILL_LEFT)}${bgAnsi}${foregroundAnsi(fg, this.mode)}${inner}${FG_RESET}${BG_RESET}${this.fg(bg, PILL_RIGHT)}`;
	}
}

function colorKey(color: Color): string {
	switch (color.kind) {
		case "indexed":
			return `i${color.index}`;
		case "rgb":
			return `r${color.r},${color.g},${color.b}`;
		case "oklch":
			return `o${color.l},${color.c},${color.h}`;
	}
}
