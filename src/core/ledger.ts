// Incremental usage totals. Rebuilt only on session switches; updated per message.

export interface UsageLike {
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly cost: { readonly total: number };
}

export class UsageLedger {
	input = 0;
	output = 0;
	cacheRead = 0;
	cacheWrite = 0;
	cost = 0;
	/** Cache hit ratio (0..1) of the latest assistant message, or null before the first one. */
	lastCacheHit: number | null = null;

	reset(): void {
		this.input = 0;
		this.output = 0;
		this.cacheRead = 0;
		this.cacheWrite = 0;
		this.cost = 0;
		this.lastCacheHit = null;
	}

	add(usage: UsageLike | undefined): void {
		if (!usage) return;
		this.input += safe(usage.input);
		this.output += safe(usage.output);
		this.cacheRead += safe(usage.cacheRead);
		this.cacheWrite += safe(usage.cacheWrite);
		this.cost += safe(usage.cost?.total);
		const prompt = safe(usage.input) + safe(usage.cacheRead) + safe(usage.cacheWrite);
		if (prompt > 0) this.lastCacheHit = safe(usage.cacheRead) / prompt;
	}
}

function safe(n: number | undefined): number {
	return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
}
