// The design system: glyphs, separators, meters and paint functions.
// Kits are built once per (theme, preset, icons) and reused.
//
// nova paints with Tau's own OKLCH palette and gradients (see fx.ts).
// calm, bold and mono use only the active pi theme's colours.

import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import type { IconSet, Preset } from "../core/config.ts";
import type { Level } from "../core/format.ts";
import { Fx } from "./fx.ts";

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export interface Icons {
	readonly brand: string;
	readonly model: string;
	readonly provider: string;
	readonly thinking: string;
	readonly cwd: string;
	readonly branch: string;
	readonly session: string;
	readonly context: string;
	readonly up: string;
	readonly down: string;
	readonly cache: string;
	readonly cost: string;
	readonly timer: string;
	readonly speed: string;
	readonly latency: string;
	readonly done: string;
	readonly ready: string;
	/** The footer status dot (Ready / Working / Compacting), sized like the folder icon. */
	readonly status: string;
	readonly running: string;
	readonly failed: string;
	readonly killed: string;
	readonly agent: string;
	readonly tasks: string;
	readonly cacheWarm: string;
	readonly cacheCold: string;
	/** Observational memory results in the chat. */
	readonly memory: string;
	readonly todoActive: string;
	readonly todoPending: string;
	readonly stall: string;
	readonly bash: string;
	readonly contextFiles: string;
	readonly skills: string;
	readonly prompts: string;
	readonly extensions: string;
}

export interface Box {
	readonly tl: string;
	readonly tr: string;
	readonly bl: string;
	readonly br: string;
	readonly v: string;
}

export interface Lines {
	readonly h: string;
	readonly box: Box;
	readonly separator: string;
	readonly meterFull: string;
	/** Half cell for smooth meters, or empty when the preset uses whole cells. */
	readonly meterHalf: string;
	readonly meterEmpty: string;
}

type Paint = (text: string) => string;

export interface Kit {
	readonly preset: Preset;
	readonly icons: Icons;
	readonly iconSet: IconSet;
	/**
	 * Space after an icon. Nerd Font glyphs differ in width: thin ones (bulb,
	 * branch, hourglass) read right with one space, wide ones (folder, check
	 * circle, brand logos) need two, or they touch the text.
	 */
	readonly gap: (icon: string) => string;
	/** Brand icon for a model: Claude, OpenAI, Google, or a sparkle. */
	readonly modelIcon: (provider: string | undefined, modelId: string) => string;
	readonly lines: Lines;
	/** True when the model chip draws a padded background pill. */
	readonly chip: boolean;
	/** Gradients and pills; only for nova. */
	readonly fx: Fx | undefined;
	readonly paint: {
		readonly brand: Paint;
		readonly accent: Paint;
		readonly secondary: Paint;
		readonly text: Paint;
		readonly muted: Paint;
		readonly dim: Paint;
		readonly success: Paint;
		readonly warning: Paint;
		readonly error: Paint;
		readonly separator: Paint;
		readonly chip: Paint;
		readonly level: (level: Level) => Paint;
		readonly thinking: (level: ThinkingLevel) => Paint;
	};
	readonly spinner: {
		readonly frames: readonly string[];
		/** The same frames without colour, for measuring. */
		readonly plain: readonly string[];
		readonly intervalMs: number;
	};
}

const ICONS: Record<IconSet, Icons> = {
	// GitHub Octicons from the Nerd Font set.
	nerd: {
		brand: "τ",
		model: "\u{f4b8}", // oct-copilot
		provider: "\u{f4ac}", // oct-cloud
		thinking: "\u{f400}", // oct-light_bulb
		cwd: "\u{f4d4}", // oct-file_directory_open_fill
		branch: "\u{f418}", // oct-git_branch
		session: "\u{f442}", // oct-comment_discussion
		context: "\u{f463}", // oct-meter
		up: "↑",
		down: "↓",
		cache: "\u{f49b}", // oct-cache
		cost: "$",
		timer: "\u{f520}", // oct-stopwatch
		speed: "\u{f427}", // oct-rocket
		latency: "\u{f4e3}", // oct-hourglass
		done: "\u{f42e}", // oct-check
		ready: "\u{f4a4}", // oct-check_circle_fill
		status: "\uf111", // fa-circle: as wide as the folder and on its centre line
		running: "\u{f46a}", // oct-sync
		failed: "\u{f52f}", // oct-x_circle
		killed: "\u{f46e}", // oct-stop
		agent: "\u{f4be}", // oct-dependabot
		tasks: "\u{f489}", // oct-terminal
		cacheWarm: "\uf490", // oct-flame
		cacheCold: "\u{f0717}", // md-snowflake
		memory: "\uf472", // oct-database
		todoActive: "●",
		todoPending: "○",
		stall: "\u{f421}", // oct-alert
		bash: "\u{f489}", // oct-terminal
		contextFiles: "\u{f405}", // oct-book
		skills: "\u{f425}", // oct-tools
		prompts: "\u{f4b5}", // oct-command_palette
		extensions: "\u{f492}", // oct-plug
	},
	unicode: {
		brand: "τ",
		model: "◆",
		provider: "◌",
		thinking: "✦",
		cwd: "▸",
		branch: "⎇",
		session: "◇",
		context: "◔",
		up: "↑",
		down: "↓",
		cache: "⟳",
		cost: "$",
		timer: "◷",
		speed: "»",
		latency: "↦",
		done: "✓",
		ready: "✓",
		status: "●",
		running: "⟳",
		failed: "✗",
		killed: "■",
		agent: "◆",
		tasks: "$",
		cacheWarm: "◉",
		cacheCold: "○",
		memory: "◆",
		todoActive: "●",
		todoPending: "○",
		stall: "‖",
		bash: "$",
		contextFiles: "▤",
		skills: "✦",
		prompts: "›",
		extensions: "⧉",
	},
	ascii: {
		brand: "t",
		model: "*",
		provider: "@",
		thinking: "~",
		cwd: ">",
		branch: "@",
		session: "#",
		context: "ctx",
		up: "^",
		down: "v",
		cache: "c",
		cost: "$",
		timer: "t",
		speed: ">>",
		latency: "->",
		done: "ok",
		ready: "ok",
		status: "*",
		running: "~",
		failed: "x",
		killed: "#",
		agent: "*",
		tasks: "$",
		cacheWarm: "c",
		cacheCold: "c",
		memory: "m",
		todoActive: "*",
		todoPending: "-",
		stall: "||",
		bash: "$",
		contextFiles: "=",
		skills: "*",
		prompts: ">",
		extensions: "+",
	},
};

/** Model brand icons from the Nerd Font set (Codicons and Devicons). */
const NERD_BRANDS: ReadonlyArray<[RegExp, string]> = [
	[/claude|anthropic/, "\u{ec82}"], // cod-claude
	[/(^|[^a-z])(gpt|o[1-9]|codex|chatgpt)|openai/, "\u{ec81}"], // cod-openai
	[/gemini|gemma|google|vertex/, "\u{e7f0}"], // dev-google
	[/copilot/, "\u{f4b8}"], // oct-copilot
];
const NERD_SPARKLE = "\u{ec10}"; // cod-sparkle
/** Thin Nerd Font glyphs: one space after them. Every other Nerd Font icon gets two. */
const NARROW_NERD = new Set([
	"\u{f400}", // oct-light_bulb
	"\u{f418}", // oct-git_branch
	"\u{f4e3}", // oct-hourglass
	"\u{f520}", // oct-stopwatch
	"\u{f42e}", // oct-check
	"\u{f467}", // oct-x
	"\u{f46a}", // oct-sync
	"\u{f46e}", // oct-stop
	"\u{f489}", // oct-terminal
	"\uf490", // oct-flame
	"\u{f0717}", // md-snowflake
]);

export function iconGap(iconSet: IconSet, icon: string): string {
	if (iconSet !== "nerd" || !isPrivateUse(icon)) return " ";
	return NARROW_NERD.has(icon) ? " " : "  ";
}

/** Nerd Font icons live in Unicode's private-use areas; ordinary symbols (●, ✓) do not. */
function isPrivateUse(icon: string): boolean {
	const cp = icon.codePointAt(0) ?? 0;
	return (cp >= 0xe000 && cp <= 0xf8ff) || (cp >= 0xf0000 && cp <= 0xffffd);
}

export function brandIcon(iconSet: IconSet, provider: string | undefined, modelId: string): string {
	if (iconSet !== "nerd") return ICONS[iconSet].model;
	const subject = `${provider ?? ""} ${modelId}`.toLowerCase();
	for (const [pattern, icon] of NERD_BRANDS) if (pattern.test(subject)) return icon;
	return NERD_SPARKLE;
}

const ROUNDED: Box = { tl: "╭", tr: "╮", bl: "╰", br: "╯", v: "│" };

const LINES: Record<Preset, Lines> = {
	nova: { h: "─", box: ROUNDED, separator: "   ", meterFull: "━", meterHalf: "╸", meterEmpty: "━" },
	calm: { h: "─", box: ROUNDED, separator: " · ", meterFull: "━", meterHalf: "", meterEmpty: "─" },
	bold: {
		h: "━",
		box: { tl: "┏", tr: "┓", bl: "┗", br: "┛", v: "┃" },
		separator: " │ ",
		meterFull: "▰",
		meterHalf: "",
		meterEmpty: "▱",
	},
	mono: {
		h: "─",
		box: { tl: "┌", tr: "┐", bl: "└", br: "┘", v: "│" },
		separator: "   ",
		meterFull: "■",
		meterHalf: "",
		meterEmpty: "·",
	},
};

const ASCII_LINES: Lines = {
	h: "-",
	box: { tl: "+", tr: "+", bl: "+", br: "+", v: "|" },
	separator: " | ",
	meterFull: "#",
	meterHalf: "",
	meterEmpty: "-",
};

const SPINNERS: Record<Preset, { frames: string[]; intervalMs: number }> = {
	nova: { frames: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], intervalMs: 80 }, // braille comet
	calm: { frames: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], intervalMs: 80 },
	bold: { frames: ["▱▱▱", "▰▱▱", "▰▰▱", "▰▰▰", "▱▰▰", "▱▱▰"], intervalMs: 110 },
	mono: { frames: ["◜", "◝", "◞", "◟"], intervalMs: 120 },
};

const ASCII_SPINNER = { frames: ["-", "\\", "|", "/"], intervalMs: 100 };

/**
 * nova with Nerd icons: a four-dot comet chasing round a 3 × 4 ring of braille
 * dots, two cells wide, about the size of the folder icon above it. One cell
 * of braille looks too small next to Nerd icons; a 4 × 4 ring too big.
 */
const COMET_SPINNER = { frames: ["⡇⠀", "⠏⠀", "⠋⠁", "⠉⠃", "⠈⠇", "⠀⡇", "⢀⡆", "⣀⡄", "⣄⡀", "⣆⠀"], intervalMs: 80 };

export const THINKING_TOKENS: Record<ThinkingLevel, ThemeColor> = {
	off: "thinkingOff",
	minimal: "thinkingMinimal",
	low: "thinkingLow",
	medium: "thinkingMedium",
	high: "thinkingHigh",
	xhigh: "thinkingXhigh",
	max: "thinkingMax",
};

let kitCache = new WeakMap<Theme, Map<string, Kit>>();

export function getKit(theme: Theme, preset: Preset, iconSet: IconSet): Kit {
	let byKey = kitCache.get(theme);
	if (!byKey) {
		byKey = new Map();
		kitCache.set(theme, byKey);
	}
	const key = `${preset}/${iconSet}`;
	let kit = byKey.get(key);
	if (!kit) {
		kit = preset === "nova" ? buildNova(theme, iconSet) : buildThemed(theme, preset, iconSet);
		byKey.set(key, kit);
	}
	return kit;
}

/** Drops cached kits, for example after a theme change. */
export function forgetKits(): void {
	kitCache = new WeakMap();
}

function thinkingPainter(make: (level: ThinkingLevel) => Paint): (level: ThinkingLevel) => Paint {
	const cache = new Map<ThinkingLevel, Paint>();
	return (level) => {
		let p = cache.get(level);
		if (!p) {
			p = make(level);
			cache.set(level, p);
		}
		return p;
	};
}

function buildNova(theme: Theme, iconSet: IconSet): Kit {
	const fx = new Fx(theme);
	const p = fx.palette;
	const c = (color: typeof p.cyan): Paint => (text) => fx.fg(color, text);
	const lines = iconSet === "ascii" ? ASCII_LINES : LINES.nova;
	const spinner = iconSet === "ascii" ? ASCII_SPINNER : iconSet === "nerd" ? COMET_SPINNER : SPINNERS.nova;
	const spinRamp = fx.ramp(spinner.frames.length, p.cyan, p.violet);
	const level: Record<Level, Paint> = { ok: c(p.mint), warn: c(p.amber), high: c(p.pink) };

	return {
		preset: "nova",
		icons: ICONS[iconSet],
		iconSet,
		gap: (icon) => iconGap(iconSet, icon),
		modelIcon: (provider, id) => brandIcon(iconSet, provider, id),
		lines,
		chip: false,
		fx,
		paint: {
			brand: (t) => theme.bold(fx.gradient(t, p.cyan, p.violet)),
			accent: c(p.cyan),
			secondary: c(p.violet),
			text: (t) => theme.fg("text", t),
			muted: c(p.slate),
			dim: c(p.dim),
			success: c(p.mint),
			warning: c(p.amber),
			error: c(p.pink),
			separator: c(p.track),
			chip: (t) => fx.pill(t),
			level: (l) => level[l],
			thinking: thinkingPainter((lvl) => (t) => fx.fg(fx.token(THINKING_TOKENS[lvl]), t)),
		},
		spinner: {
			frames: spinner.frames.map((frame, i) => `${spinRamp[i] ?? ""}${frame}\x1b[39m`),
			plain: spinner.frames,
			intervalMs: spinner.intervalMs,
		},
	};
}

function buildThemed(theme: Theme, preset: Preset, iconSet: IconSet): Kit {
	const fg = (token: ThemeColor): Paint => (text) => theme.fg(token, text);
	const mono = preset === "mono";
	const lines = iconSet === "ascii" ? ASCII_LINES : LINES[preset];
	const spinnerSpec = iconSet === "ascii" ? ASCII_SPINNER : SPINNERS[preset];
	const spinnerPaint = mono ? fg("muted") : fg("accent");

	const levelPaint: Record<Level, Paint> = {
		ok: mono ? fg("muted") : fg("success"),
		warn: fg("warning"),
		high: fg("error"),
	};

	return {
		preset,
		icons: ICONS[iconSet],
		iconSet,
		gap: (icon) => iconGap(iconSet, icon),
		modelIcon: (provider, id) => brandIcon(iconSet, provider, id),
		lines,
		chip: preset === "bold",
		fx: undefined,
		paint: {
			brand: mono ? (t) => theme.bold(theme.fg("text", t)) : (t) => theme.bold(theme.fg("accent", t)),
			accent: mono ? fg("text") : fg("accent"),
			secondary: mono ? fg("muted") : fg("mdLink"),
			text: fg("text"),
			muted: fg("muted"),
			dim: fg("dim"),
			success: mono ? fg("muted") : fg("success"),
			warning: fg("warning"),
			error: fg("error"),
			separator: preset === "bold" ? fg("borderMuted") : fg("dim"),
			chip: preset === "bold" ? (t) => theme.style(t, { fg: "accent", bg: "selectedBg", bold: true }) : fg("accent"),
			level: (l) => levelPaint[l],
			thinking: thinkingPainter((lvl) => (mono ? fg("muted") : fg(THINKING_TOKENS[lvl] ?? "muted"))),
		},
		spinner: { frames: spinnerSpec.frames.map(spinnerPaint), plain: spinnerSpec.frames, intervalMs: spinnerSpec.intervalMs },
	};
}
