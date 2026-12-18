// A header above each answer: "claude · 13:31 · 4.2s". pi draws assistant
// messages itself, so Tau saves a small custom entry when a run starts (drawn
// as the header, right above the answer) and one when it ends (not drawn; it
// carries the duration so restored sessions show it too). Neither reaches the
// model's context.

import type { Component } from "@earendil-works/pi-tui";
import { formatDuration } from "../core/format.ts";
import { oneLine } from "../core/text.ts";
import type { MemoryEvent } from "../integrations/memory.ts";
import { brandIcon, type Kit } from "./design.ts";
import { memoryLines } from "./memory.ts";

export const TURN_ENTRY = "tau.turn";
export const TURN_END_ENTRY = "tau.turn.end";

export interface TurnData {
	/** Date.now() when the run started. */
	readonly at: number;
	readonly model?: string;
	readonly provider?: string;
}

/** "claude", "gpt", "gemini": the first part of the model id. */
export function modelLabel(modelId: string | undefined): string {
	if (!modelId) return "assistant";
	return modelId.split(/[-_/ .]/)[0]!.toLowerCase() || modelId;
}

export function clockTime(at: number): string {
	const d = new Date(at);
	return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function turnHeader(kit: Kit, turn: TurnData, durationMs: number | undefined): string {
	const { paint } = kit;
	const icon = brandIcon(kit.iconSet, turn.provider, turn.model ?? "");
	const took = durationMs !== undefined ? ` · ${durationMs < 1_000 ? `${(durationMs / 1_000).toFixed(1)}s` : formatDuration(durationMs)}` : "";
	return ` ${paint.secondary(icon)}  ${paint.secondary(oneLine(modelLabel(turn.model)))}${paint.dim(` · ${clockTime(turn.at)}${took}`)}`;
}

/** Durations by run start, from saved end entries (session replay). */
export function turnDurations(entries: Iterable<unknown>): Map<number, number> {
	const out = new Map<number, number>();
	for (const entry of entries) {
		const e = entry as { type?: string; customType?: string; data?: { at?: unknown; durationMs?: unknown } };
		if (e?.type !== "custom" || e.customType !== TURN_END_ENTRY) continue;
		if (typeof e.data?.at === "number" && typeof e.data.durationMs === "number") out.set(e.data.at, e.data.durationMs);
	}
	return out;
}

/**
 * The header line; looks the duration up at render time, so it appears when
 * the run ends. Expanded (pi's expand key), it also lists the observational
 * memory steps of this answer: they are debug detail, hidden otherwise.
 */
export class TurnHeaderComponent implements Component {
	private readonly kit: () => Kit;
	private readonly turn: TurnData;
	private readonly duration: (at: number) => number | undefined;
	private readonly memory: () => readonly MemoryEvent[];
	private readonly expanded: boolean;

	constructor(
		kit: () => Kit,
		turn: TurnData,
		duration: (at: number) => number | undefined,
		memory: () => readonly MemoryEvent[] = () => [],
		expanded = false,
	) {
		this.kit = kit;
		this.turn = turn;
		this.duration = duration;
		this.memory = memory;
		this.expanded = expanded;
	}

	render(width: number): string[] {
		const kit = this.kit();
		// pi already leaves an empty line above custom entries.
		const lines = [turnHeader(kit, this.turn, this.duration(this.turn.at))];
		if (this.expanded) for (const event of this.memory()) lines.push(...memoryLines(kit, event, true, width));
		return lines;
	}

	invalidate(): void {}
}
