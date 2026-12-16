// Context window maths: where compaction triggers and how the bar is laid out.

export interface CompactionInputs {
	readonly window: number;
	readonly provider: string | undefined;
	readonly modelId: string | undefined;
	/** pi's effective settings (pi.getSettings()). */
	readonly settings: unknown;
	/** True when pi-observational-memory is loaded, so its own trigger applies. */
	readonly memoryLoaded: boolean;
}

export interface CompactionPoint {
	readonly tokens: number;
	readonly source: "pi" | "memory";
}

const PI_RESERVE_DEFAULT = 16_384;
const MEMORY_DEFAULTS = { mode: "calibrated", tokens: 81_000, ratio: 0.68 };

/** The earliest point at which context gets compacted, or undefined when auto-compaction is off. */
export function compactionPoint(input: CompactionInputs): CompactionPoint | undefined {
	const { window } = input;
	if (!(window > 0)) return undefined;
	const settings = record(input.settings);
	const candidates: CompactionPoint[] = [];

	// pi: compacts when context exceeds window - reserveTokens (per-model override first).
	const compaction = record(settings.compaction);
	if (compaction.enabled !== false) {
		const key = `${input.provider ?? ""}/${input.modelId ?? ""}`;
		const override = record(record(compaction.modelOverrides)[key]);
		const reserve = num(override.reserveTokens) ?? num(compaction.reserveTokens) ?? PI_RESERVE_DEFAULT;
		candidates.push({ tokens: Math.max(0, window - reserve), source: "pi" });
	}

	// pi-observational-memory: a fixed token count, or a share of the window in ratio mode.
	if (input.memoryLoaded) {
		const om = record(settings["observational-memory"]);
		const mode = om.compactAfterTokensMode === "ratio" ? "ratio" : MEMORY_DEFAULTS.mode;
		const tokens =
			mode === "ratio"
				? Math.max(1, Math.floor(window * (num(om.compactAfterTokensRatio) ?? MEMORY_DEFAULTS.ratio)))
				: (num(om.compactAfterTokens) ?? MEMORY_DEFAULTS.tokens);
		candidates.push({ tokens: Math.min(tokens, window), source: "memory" });
	}

	return candidates.sort((a, b) => a.tokens - b.tokens)[0];
}

export type Cell = "full" | "half" | "empty" | "marker";

/**
 * Lays out a bar of `cells` columns with half-cell precision. The marker replaces
 * the cell where `markerPercent` falls (it never disappears behind the fill) and
 * stays at least `endGap` cells before the end, so it never reads as an end cap.
 */
export function barCells(percent: number, cells: number, markerPercent?: number, endGap = 0): Cell[] {
	if (cells <= 0) return [];
	const p = clamp(percent);
	let halves = Math.round((p / 100) * cells * 2);
	if (p > 0 && halves === 0) halves = 1;
	const out: Cell[] = [];
	for (let i = 0; i < cells; i++) {
		const filledHalves = halves - i * 2;
		out.push(filledHalves >= 2 ? "full" : filledHalves === 1 ? "half" : "empty");
	}
	if (markerPercent !== undefined && Number.isFinite(markerPercent)) {
		const last = Math.max(0, cells - 1 - endGap);
		const index = Math.min(last, Math.max(0, Math.round((clamp(markerPercent) / 100) * cells) - 1));
		out[index] = "marker";
	}
	return out;
}

function clamp(n: number): number {
	return Math.min(100, Math.max(0, Number.isFinite(n) ? n : 0));
}

function record(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function num(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}
