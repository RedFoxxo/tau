// Per-run telemetry. Every method is O(1); onDelta runs once per streamed chunk.

export interface RunSummary {
	readonly durationMs: number;
	/** Time from run start to the first streamed token, or null when nothing streamed. */
	readonly ttftMs: number | null;
	readonly outputTokens: number;
	/** Output tokens per second of streaming time, or null when it cannot be measured. */
	readonly tps: number | null;
	readonly stalls: number;
	readonly stallMs: number;
}

export const STALL_THRESHOLD_MS = 1_000;
/** Below these, tokens/second is noise (one network chunk), so it is not reported. */
export const MIN_TPS_TOKENS = 16;
export const MIN_TPS_STREAM_MS = 250;

export class RunTracker {
	private runStart: number | null = null;
	private firstToken: number | null = null;
	private messageFirst: number | null = null;
	private lastDelta = 0;
	private inStall = false;
	private streamMs = 0;
	private outputTokens = 0;
	private stalls = 0;
	private stallMs = 0;

	get running(): boolean {
		return this.runStart !== null;
	}

	get startedAt(): number | null {
		return this.runStart;
	}

	start(now: number): void {
		if (this.runStart !== null) return;
		this.runStart = now;
		this.firstToken = null;
		this.messageFirst = null;
		this.inStall = false;
		this.streamMs = 0;
		this.outputTokens = 0;
		this.stalls = 0;
		this.stallMs = 0;
	}

	/** Call for every non-empty text, thinking or tool-call delta. */
	delta(now: number): void {
		if (this.runStart === null) return;
		if (this.messageFirst === null) {
			this.messageFirst = now;
			this.firstToken ??= now;
			this.lastDelta = now;
			return;
		}
		const gap = now - this.lastDelta;
		if (gap >= STALL_THRESHOLD_MS) {
			if (!this.inStall) this.stalls++;
			this.inStall = true;
			this.stallMs += gap;
		} else {
			this.inStall = false;
		}
		this.lastDelta = now;
	}

	/** Call when an assistant message finishes. */
	messageEnd(now: number, outputTokens: number): void {
		if (this.runStart === null) return;
		if (this.messageFirst !== null) {
			this.streamMs += now - this.messageFirst;
		}
		if (Number.isFinite(outputTokens) && outputTokens > 0) this.outputTokens += outputTokens;
		this.messageFirst = null;
		this.inStall = false;
	}

	/** Ends the run and returns its summary, or undefined when no run was active. */
	finish(now: number): RunSummary | undefined {
		if (this.runStart === null) return undefined;
		const start = this.runStart;
		this.runStart = null;
		const measurable = this.outputTokens >= MIN_TPS_TOKENS && this.streamMs >= MIN_TPS_STREAM_MS;
		const tps = measurable ? Math.round((this.outputTokens / this.streamMs) * 10_000) / 10 : null;
		return {
			durationMs: now - start,
			ttftMs: this.firstToken === null ? null : this.firstToken - start,
			outputTokens: this.outputTokens,
			tps,
			stalls: this.stalls,
			stallMs: this.stallMs,
		};
	}
}
