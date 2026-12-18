// Tau settings: defaults, validation and (de)serialization. Pure except load/save.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { THEME_IDS } from "../themes/catalogue.ts";

/** Theme ids (themes/catalogue.ts); the setting keeps its old name, `preset`. */
export const PRESETS = THEME_IDS;
/** Looks that were removed: they fall back to nova. */
const REMOVED_PRESETS = new Set(["calm", "bold", "mono"]);
export const ICON_SETS = ["nerd", "unicode", "ascii"] as const;
export const HEADERS = ["tau", "pi", "none"] as const;
/** How much the dock above the editor shows: one line per section, a few lines, or everything. */
export const DOCK_SIZES = ["compact", "normal", "full"] as const;
export const FOOTER_SEGMENTS = [
	"cwd",
	"branch",
	"session",
	"model",
	"context",
	"cost",
	"cacheTimer",
	"timer",
	"statuses",
	"tokens",
	"cache",
	"lastRun",
] as const;

export type Preset = (typeof PRESETS)[number];
export type IconSet = (typeof ICON_SETS)[number];
export type HeaderMode = (typeof HEADERS)[number];
export type DockSize = (typeof DOCK_SIZES)[number];
export type FooterSegment = (typeof FOOTER_SEGMENTS)[number];

export interface TauConfig {
	enabled: boolean;
	/** The theme (themes/catalogue.ts). */
	preset: Preset;
	/** Choosing a theme also sets pi's theme to its matching pair, so the chat matches. */
	piTheme: boolean;
	icons: IconSet;
	header: HeaderMode;
	/** Agents, todos and tasks in the dock: compact, normal or full (Alt+V cycles). */
	dockSize: DockSize;
	/** Show the model's thinking in the chat (pi's Ctrl+T also collapses it). */
	showThinking: boolean;
	footer: Record<FooterSegment, boolean>;
	editor: {
		/** Show the model and thinking level (or bash mode) in the editor's top border. */
		modeLabel: boolean;
		/** Draw pi's working spinner into the box's top border (replaces the label while working). */
		spinnerInBorder: boolean;
		/** Draw the context bar, with the compaction marker, into the editor's bottom border. */
		contextBar: boolean;
		/** While the agent works, Esc must be pressed twice to stop it. */
		doubleEscape: boolean;
	};
}

export function defaultConfig(): TauConfig {
	return {
		enabled: true,
		preset: "nova",
		piTheme: true,
		icons: "nerd",
		header: "tau",
		dockSize: "normal",
		showThinking: true,
		footer: {
			cwd: true,
			branch: true,
			session: true,
			model: false,
			context: true,
			cost: true,
			cacheTimer: true,
			timer: true,
			statuses: true,
			// Details, off by default: they rarely change what you do next.
			tokens: false,
			cache: false,
			lastRun: false,
		},
		editor: { modeLabel: true, spinnerInBorder: false, contextBar: false, doubleEscape: true },
	};
}

/** Merges unknown JSON over the defaults. Invalid values fall back and produce warnings. */
export function parseConfig(raw: unknown): { config: TauConfig; warnings: string[] } {
	const config = defaultConfig();
	const warnings: string[] = [];
	if (raw === undefined || raw === null) return { config, warnings };
	if (!isRecord(raw)) {
		warnings.push("tau.json is not an object; using defaults");
		return { config, warnings };
	}

	config.enabled = pickBool(raw, "enabled", config.enabled, warnings);
	if (typeof raw.preset === "string" && REMOVED_PRESETS.has(raw.preset)) warnings.push(`the ${raw.preset} look was removed; using nova (pick another with /tau)`);
	else config.preset = pickEnum(raw, "preset", PRESETS, config.preset, warnings);
	config.piTheme = pickBool(raw, "piTheme", config.piTheme, warnings);
	config.icons = pickEnum(raw, "icons", ICON_SETS, config.icons, warnings);
	config.header = pickEnum(raw, "header", HEADERS, config.header, warnings);
	config.dockSize = pickEnum(raw, "dockSize", DOCK_SIZES, config.dockSize, warnings);
	config.showThinking = pickBool(raw, "showThinking", config.showThinking, warnings);

	if (isRecord(raw.footer)) {
		for (const key of FOOTER_SEGMENTS) {
			config.footer[key] = pickBool(raw.footer, key, config.footer[key], warnings, "footer.");
		}
	} else if (raw.footer !== undefined) {
		warnings.push("footer must be an object");
	}

	if (isRecord(raw.editor)) {
		config.editor.modeLabel = pickBool(raw.editor, "modeLabel", config.editor.modeLabel, warnings, "editor.");
		config.editor.spinnerInBorder = pickBool(
			raw.editor,
			"spinnerInBorder",
			config.editor.spinnerInBorder,
			warnings,
			"editor.",
		);
		config.editor.contextBar = pickBool(raw.editor, "contextBar", config.editor.contextBar, warnings, "editor.");
		config.editor.doubleEscape = pickBool(raw.editor, "doubleEscape", config.editor.doubleEscape, warnings, "editor.");
	} else if (raw.editor !== undefined) {
		warnings.push("editor must be an object");
	}

	return { config, warnings };
}

/** Returns a new config with one setting changed. */
export function applySetting(config: TauConfig, id: string, value: string): TauConfig {
	const next = structuredClone(config);
	const on = value === "on";
	if (id === "enabled") next.enabled = on;
	else if (id === "preset" && (PRESETS as readonly string[]).includes(value)) next.preset = value as TauConfig["preset"];
	else if (id === "piTheme") next.piTheme = on;
	else if (id === "icons" && (ICON_SETS as readonly string[]).includes(value)) next.icons = value as TauConfig["icons"];
	else if (id === "header" && (HEADERS as readonly string[]).includes(value)) next.header = value as TauConfig["header"];
	else if (id === "dockSize" && (DOCK_SIZES as readonly string[]).includes(value)) next.dockSize = value as DockSize;
	else if (id === "showThinking") next.showThinking = on;
	else if (id === "editor.modeLabel") next.editor.modeLabel = on;
	else if (id === "editor.spinnerInBorder") next.editor.spinnerInBorder = on;
	else if (id === "editor.contextBar") next.editor.contextBar = on;
	else if (id === "editor.doubleEscape") next.editor.doubleEscape = on;
	else if (id.startsWith("footer.")) {
		const key = id.slice("footer.".length) as FooterSegment;
		if ((FOOTER_SEGMENTS as readonly string[]).includes(key)) next.footer[key] = on;
	}
	return next;
}

/** The next dock size for Alt+V: compact → normal → full → compact. */
export function nextDockSize(size: DockSize): DockSize {
	return DOCK_SIZES[(DOCK_SIZES.indexOf(size) + 1) % DOCK_SIZES.length]!;
}

export function loadConfig(path: string): { config: TauConfig; warnings: string[] } {
	if (!existsSync(path)) return { config: defaultConfig(), warnings: [] };
	try {
		return parseConfig(JSON.parse(readFileSync(path, "utf8")));
	} catch (error) {
		return { config: defaultConfig(), warnings: [`Could not read ${path}: ${(error as Error).message}`] };
	}
}

/**
 * Saves only the values that differ from the defaults, so a future change of a
 * default reaches users who never touched that setting. Atomic: a crash
 * mid-save never leaves a half-written file.
 */
export function saveConfig(path: string, config: TauConfig): void {
	mkdirSync(dirname(path), { recursive: true });
	const tmp = `${path}.${process.pid}.tmp`;
	writeFileSync(tmp, `${JSON.stringify(diffFromDefaults(config), null, 2)}\n`, "utf8");
	renameSync(tmp, path);
}

/** The parts of `config` that differ from `defaultConfig()`. */
export function diffFromDefaults(config: TauConfig): Partial<TauConfig> {
	return (diff(config, defaultConfig()) ?? {}) as Partial<TauConfig>;
}

function diff(value: unknown, base: unknown): unknown {
	if (isRecord(value) && isRecord(base)) {
		const out: Record<string, unknown> = {};
		for (const [key, v] of Object.entries(value)) {
			const d = diff(v, base[key]);
			if (d !== undefined) out[key] = d;
		}
		return Object.keys(out).length > 0 ? out : undefined;
	}
	return value === base ? undefined : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pickBool(
	obj: Record<string, unknown>,
	key: string,
	fallback: boolean,
	warnings: string[],
	prefix = "",
): boolean {
	const value = obj[key];
	if (value === undefined) return fallback;
	if (typeof value === "boolean") return value;
	warnings.push(`${prefix}${key} must be true or false`);
	return fallback;
}

function pickEnum<T extends string>(
	obj: Record<string, unknown>,
	key: string,
	allowed: readonly T[],
	fallback: T,
	warnings: string[],
): T {
	const value = obj[key];
	if (value === undefined) return fallback;
	if (typeof value === "string" && (allowed as readonly string[]).includes(value)) return value as T;
	warnings.push(`${key} must be one of ${allowed.join(", ")}`);
	return fallback;
}
