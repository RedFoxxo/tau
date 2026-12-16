// Context window maths: where compaction triggers and how the bar is laid out.

export interface CompactionInputs {
	readonly window: number;
	readonly provider: string | undefined;
	readonly modelId: string | undefined;
	/** pi's effective settings (pi.getSettings()). */
	readonly settings: unknown;
	/** True when pi-observational-memory is loaded, so its own trigger applies. */
	readonly memoryLoaded: boolean;
	/** The real context size (pi's count), to convert the memory threshold to it. */
	readonly realTokens?: number | null;
	/** pi-observational-memory's own estimate of the same conversation (see memoryEstimate). */
	readonly memoryEstimate?: number;
	/** The fixed part of the real count the estimate never sees (system prompt, tools), measured at the session's first answer. */
	readonly overhead?: number;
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
		// It compares its threshold with its own, smaller estimate of the conversation (messages
		// only, ~chars/4), not with pi's real count. Convert it, or the marker promises a
		// compaction that comes much later; beyond the window it never comes first.
		// real ≈ fixed part + factor × estimate: the fixed part (system prompt, tools) is
		// measured at the first answer, the factor (tokenizer drift) from the current numbers.
		const real = input.realTokens ?? undefined;
		const estimate = input.memoryEstimate;
		let scaled: number | undefined;
		if (real && estimate && estimate > 0) {
			const overhead = Math.max(0, Math.min(input.overhead ?? 0, real));
			const factor = Math.max(1, (real - overhead) / estimate);
			scaled = Math.round(overhead + factor * tokens);
		}
		if (scaled === undefined) {
			// Not measurable yet (no answer). Its real point is never below the raw threshold,
			// so pi's point is certainly first when it is lower; otherwise no marker at all.
			const pi = candidates.find((c) => c.source === "pi");
			return pi && pi.tokens <= tokens ? pi : undefined;
		}
		if (scaled < window) candidates.push({ tokens: scaled, source: "memory" });
	}

	return candidates.sort((a, b) => a.tokens - b.tokens)[0];
}

/**
 * pi-observational-memory's progress measure (its rawTokensSinceLastCompaction):
 * the estimated tokens of conversation entries since the last compaction's
 * first kept entry. `estimate` is pi's estimateTokens for one message.
 */
export function memoryEstimate(entries: readonly unknown[], estimate: (message: unknown) => number): number {
	type E = { type?: string; id?: string; firstKeptEntryId?: string; message?: unknown; content?: unknown; summary?: unknown };
	const list = entries as readonly E[];
	let start = 0;
	for (let i = list.length - 1; i >= 0; i--) {
		if (list[i]?.type !== "compaction") continue;
		const kept = list.findIndex((e) => e?.id === list[i]!.firstKeptEntryId);
		start = kept >= 0 ? kept : i + 1;
		break;
	}
	let total = 0;
	for (let i = start; i < list.length; i++) {
		const e = list[i];
		if (e?.type === "message" && e.message) total += estimate(e.message);
		else if (e?.type === "custom_message" && typeof e.content === "string") total += Math.ceil(e.content.length / 4);
		else if (e?.type === "custom_message" && Array.isArray(e.content)) {
			for (const block of e.content as Array<{ type?: string; text?: string }>) if (block?.type === "text" && block.text) total += Math.ceil(block.text.length / 4);
		} else if (e?.type === "branch_summary" && typeof e.summary === "string") total += Math.ceil(e.summary.length / 4);
	}
	return total;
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
