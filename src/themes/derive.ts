// From one theme's colours to everything that paints the screen: Tau's own
// palette (ui/fx.ts) and a complete pi theme (every token pi's schema asks
// for). Tints are mixed from the theme's background, so panels sit on it the
// way the original palette intends.

import { colorToHex, mixColors, parseColor, type Color } from "@earendil-works/pi-tui";
import type { Palette } from "../ui/fx.ts";
import { themeById, type PaletteKey, type SyntaxRole, type ThemeColors, type ThemeDef } from "./catalogue.ts";

export type Appearance = "dark" | "light";

const PI_THEME_PREFIX = "tau-";

/** pi's name for one appearance of a theme: tau-nova-dark. */
export function piThemeName(id: string, appearance: Appearance): string {
	return `${PI_THEME_PREFIX}${id}-${appearance}`;
}

/** pi's theme setting that follows the terminal: light first, dark second. */
export function piThemeSetting(id: string): string {
	return `${piThemeName(id, "light")}/${piThemeName(id, "dark")}`;
}

/** The Tau theme a pi theme setting belongs to, when it is one of Tau's. */
export function themeOfPiSetting(setting: string | undefined): string | undefined {
	const first = setting?.split("/")[0];
	const m = first?.match(/^tau-(.+)-(dark|light)$/);
	return m && themeById(m[1]!) ? m[1] : undefined;
}

const color = (value: string): Color => parseColor(value);
const hex = (value: string | Color): string => colorToHex(typeof value === "string" ? parseColor(value) : value);
/** `amount` of `to` in `from`, mixed in sRGB: tints of a background stay the background's hue. */
const mix = (from: string, to: string, amount: number): string => colorToHex(mixColors(color(from), color(to), amount, "srgb"));

/** Mixing amounts that differ between dark and light backgrounds. */
function amounts(appearance: Appearance) {
	const dark = appearance === "dark";
	return {
		track: dark ? 0.5 : 0.35,
		pillBg: dark ? 0.26 : 0.16,
		pillFg: dark ? 0.3 : 0.4,
		panelBg: dark ? 0.06 : 0.05,
		codeBg: dark ? 0.12 : 0.07,
		message: dark ? 0.16 : 0.1,
		selected: dark ? 0.26 : 0.18,
		toolPending: dark ? 0.08 : 0.05,
		toolResult: dark ? 0.16 : 0.12,
		search: 0.3,
		scrollTrack: dark ? 0.18 : 0.14,
		border: 0.35,
	};
}

const ok = (c: ThemeColors) => c.success ?? c.green;
const warn = (c: ThemeColors) => c.warning ?? c.yellow;
const bad = (c: ThemeColors) => c.error ?? c.red;

/** Tau's palette for one appearance of a theme. */
export function tauPalette(theme: ThemeDef, appearance: Appearance): Palette {
	const c = theme[appearance];
	const a = amounts(appearance);
	const derived: Record<PaletteKey, string> = {
		cyan: c.accent,
		violet: c.secondary,
		mint: ok(c),
		amber: warn(c),
		pink: bad(c),
		slate: c.muted,
		dim: c.dim,
		track: mix(c.bg, c.dim, a.track),
		pillBg: mix(c.bg, c.secondary, a.pillBg),
		pillFg: mix(c.text, appearance === "dark" ? c.accent : c.secondary, a.pillFg),
		panelBg: mix(c.bg, c.secondary, a.panelBg),
		codeBg: mix(c.bg, c.text, a.codeBg),
		// The brightest point of the shimmer: near white on dark, deep on light.
		glow: appearance === "dark" ? mix("#ffffff", c.accent, 0.18) : mix(c.text, c.secondary, 0.5),
	};
	const out = {} as Record<PaletteKey, Color>;
	for (const key of Object.keys(derived) as PaletteKey[]) out[key] = color(c.tau?.[key] ?? derived[key]);
	return out;
}

function syntax(c: ThemeColors): Record<SyntaxRole, string> {
	return {
		keyword: c.purple,
		function: c.blue,
		string: c.green,
		number: c.orange,
		type: c.yellow,
		variable: c.text,
		operator: c.cyan,
		punctuation: c.muted,
		comment: c.dim,
		...c.syntax,
	};
}

/** A complete pi theme (the JSON pi loads) for one appearance of a theme. */
export function piTheme(theme: ThemeDef, appearance: Appearance): Record<string, unknown> {
	const c = theme[appearance];
	const a = amounts(appearance);
	const s = syntax(c);
	const searchBg = mix(c.bg, warn(c), a.search);
	const colors: Record<string, string> = {
		accent: c.accent,
		border: mix(c.accent, c.dim, a.border),
		borderAccent: c.secondary,
		borderMuted: c.dim,
		success: ok(c),
		error: bad(c),
		warning: warn(c),
		muted: c.muted,
		dim: c.dim,
		text: c.text,
		thinkingText: c.muted,
		selectedBg: mix(c.bg, c.accent, a.selected),
		scrollbarTrack: mix(c.bg, c.text, a.scrollTrack),
		scrollbarThumb: c.muted,
		searchMatchBg: searchBg,
		searchMatchText: c.text,
		userMessageBg: mix(c.bg, c.accent, a.message),
		userMessageText: c.text,
		customMessageBg: mix(c.bg, c.secondary, a.message),
		customMessageText: c.muted,
		customMessageLabel: c.secondary,
		toolPendingBg: mix(c.bg, c.text, a.toolPending),
		toolSuccessBg: mix(c.bg, ok(c), a.toolResult),
		toolErrorBg: mix(c.bg, bad(c), a.toolResult),
		toolTitle: c.text,
		toolOutput: c.muted,
		mdHeading: c.accent,
		mdLink: c.blue,
		mdLinkUrl: c.dim,
		mdCode: c.secondary,
		mdCodeBlock: s.string,
		mdCodeBlockBorder: c.dim,
		mdQuote: c.muted,
		mdQuoteBorder: c.dim,
		mdHr: c.dim,
		mdListBullet: c.accent,
		toolDiffAdded: ok(c),
		toolDiffRemoved: bad(c),
		toolDiffContext: c.muted,
		syntaxComment: s.comment,
		syntaxKeyword: s.keyword,
		syntaxFunction: s.function,
		syntaxVariable: s.variable,
		syntaxString: s.string,
		syntaxNumber: s.number,
		syntaxType: s.type,
		syntaxOperator: s.operator,
		syntaxPunctuation: s.punctuation,
		// Thinking levels climb from quiet to the theme's hottest colour.
		thinkingOff: c.dim,
		thinkingMinimal: mix(c.dim, c.accent, 0.4),
		thinkingLow: c.accent,
		thinkingMedium: mix(c.accent, c.secondary, 0.5),
		thinkingHigh: c.secondary,
		thinkingXhigh: mix(c.secondary, bad(c), 0.55),
		thinkingMax: bad(c),
		bashMode: ok(c),
	};
	for (const key of Object.keys(colors)) colors[key] = hex(colors[key]!);
	return {
		$schema: "https://pi.dev/schemas/theme.schema.json",
		name: piThemeName(theme.id, appearance),
		appearance,
		colors,
		export: { pageBg: hex(c.bg), cardBg: mix(c.bg, c.text, a.toolPending), infoBg: searchBg },
	};
}

/** Every pi theme file Tau ships: themes/<name>.json, as written by `npm run themes`. */
export function piThemeFiles(themes: readonly ThemeDef[]): Array<{ readonly file: string; readonly text: string }> {
	return themes.flatMap((theme) =>
		(["dark", "light"] as const).map((appearance) => ({
			file: `${piThemeName(theme.id, appearance)}.json`,
			text: `${JSON.stringify(piTheme(theme, appearance), null, "\t")}\n`,
		})),
	);
}
