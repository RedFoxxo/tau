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
	/** What pi counts besides assistant messages (usage entries, tool results, summaries), as last synced. */
	private extra = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };

	/** Replaces the non-assistant usage in the totals; they are re-read from the session, so no delta is tracked. */
	setExtra(usages: Iterable<UsageLike | undefined>): void {
		const next = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
		for (const usage of usages) {
			if (!usage) continue;
			next.input += safe(usage.input);
			next.output += safe(usage.output);
			next.cacheRead += safe(usage.cacheRead);
			next.cacheWrite += safe(usage.cacheWrite);
			next.cost += safe(usage.cost?.total);
		}
		this.input += next.input - this.extra.input;
		this.output += next.output - this.extra.output;
		this.cacheRead += next.cacheRead - this.extra.cacheRead;
		this.cacheWrite += next.cacheWrite - this.extra.cacheWrite;
		this.cost += next.cost - this.extra.cost;
		this.extra = next;
	}

	reset(): void {
		this.extra = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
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

/**
 * Usage pi's own footer counts that is not an assistant message: `usage` entries (cache
 * warming, `pi.appendUsage`), tool results that carry usage (subagents, codemode), and
 * compaction and branch summaries.
 */
export function extraUsage(entries: Iterable<unknown>): UsageLike[] {
	const out: UsageLike[] = [];
	for (const entry of entries) {
		const e = entry as { type?: string; usage?: UsageLike; message?: { role?: string; usage?: UsageLike } };
		if (e.type === "usage" || e.type === "compaction" || e.type === "branch_summary") {
			if (e.usage) out.push(e.usage);
		} else if (e.type === "message" && e.message?.role === "toolResult" && e.message.usage) out.push(e.message.usage);
	}
	return out;
}
