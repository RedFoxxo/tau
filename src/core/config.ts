// Tau settings: defaults, validation and (de)serialization. Pure except load/save.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const PRESETS = ["nova", "calm", "bold", "mono"] as const;
export const ICON_SETS = ["nerd", "unicode", "ascii"] as const;
export const HEADERS = ["tau", "pi", "none"] as const;
export const FOOTER_SEGMENTS = [
	"cwd",
	"branch",
	"session",
	"model",
	"context",
	"tokens",
	"cache",
	"cost",
	"timer",
	"lastRun",
	"statuses",
] as const;

export type Preset = (typeof PRESETS)[number];
export type IconSet = (typeof ICON_SETS)[number];
export type HeaderMode = (typeof HEADERS)[number];
export type FooterSegment = (typeof FOOTER_SEGMENTS)[number];

export interface TauConfig {
	enabled: boolean;
	preset: Preset;
	icons: IconSet;
	header: HeaderMode;
	footer: Record<FooterSegment, boolean>;
	editor: {
		/** Show the model and thinking level (or bash mode) in the editor's top border. */
		modeLabel: boolean;
		/** Show pi's working spinner inside the editor border instead of a separate row. */
		spinnerInBorder: boolean;
		/** Draw the context bar, with the compaction marker, into the editor's bottom border. */
		contextBar: boolean;
	};
}

export function defaultConfig(): TauConfig {
	return {
		enabled: true,
		preset: "nova",
		icons: "nerd",
		header: "tau",
		footer: {
			cwd: true,
			branch: true,
			session: true,
			model: false,
			context: false,
			tokens: true,
			cache: true,
			cost: true,
			timer: true,
			lastRun: true,
			statuses: true,
		},
		editor: { modeLabel: true, spinnerInBorder: true, contextBar: true },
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
	config.preset = pickEnum(raw, "preset", PRESETS, config.preset, warnings);
	config.icons = pickEnum(raw, "icons", ICON_SETS, config.icons, warnings);
	config.header = pickEnum(raw, "header", HEADERS, config.header, warnings);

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
	else if (id === "icons" && (ICON_SETS as readonly string[]).includes(value)) next.icons = value as TauConfig["icons"];
	else if (id === "header" && (HEADERS as readonly string[]).includes(value)) next.header = value as TauConfig["header"];
	else if (id === "editor.modeLabel") next.editor.modeLabel = on;
	else if (id === "editor.spinnerInBorder") next.editor.spinnerInBorder = on;
	else if (id === "editor.contextBar") next.editor.contextBar = on;
	else if (id.startsWith("footer.")) {
		const key = id.slice("footer.".length) as FooterSegment;
		if ((FOOTER_SEGMENTS as readonly string[]).includes(key)) next.footer[key] = on;
	}
	return next;
}

export function loadConfig(path: string): { config: TauConfig; warnings: string[] } {
	if (!existsSync(path)) return { config: defaultConfig(), warnings: [] };
	try {
		return parseConfig(JSON.parse(readFileSync(path, "utf8")));
	} catch (error) {
		return { config: defaultConfig(), warnings: [`Could not read ${path}: ${(error as Error).message}`] };
	}
}

/** Atomic write: a crash mid-save never leaves a half-written file. */
export function saveConfig(path: string, config: TauConfig): void {
	mkdirSync(dirname(path), { recursive: true });
	const tmp = `${path}.${process.pid}.tmp`;
	writeFileSync(tmp, `${JSON.stringify(config, null, 2)}\n`, "utf8");
	renameSync(tmp, path);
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
