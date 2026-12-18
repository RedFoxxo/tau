import assert from "node:assert/strict";
import { test } from "node:test";
import { extraUsage, UsageLedger } from "../src/core/ledger.ts";

const usage = (cost: number, input = 10) => ({ input, output: 5, cacheRead: 0, cacheWrite: 0, cost: { total: cost } });

test("the totals match pi's footer: assistant messages, usage entries, tool results, summaries", () => {
	const entries = [
		{ type: "message", message: { role: "assistant", usage: usage(1) } },
		{ type: "usage", kind: "cache_warm", usage: usage(0.25) },
		{ type: "message", message: { role: "toolResult", usage: usage(0.5) } },
		{ type: "message", message: { role: "toolResult" } },
		{ type: "compaction", usage: usage(0.125) },
		{ type: "branch_summary", usage: usage(0.0625) },
		{ type: "custom", usage: usage(99) },
	];
	const ledger = new UsageLedger();
	for (const e of entries) if (e.type === "message" && e.message?.role === "assistant") ledger.add(e.message.usage);
	ledger.setExtra(extraUsage(entries));
	assert.equal(ledger.cost, 1.9375);
	assert.equal(ledger.input, 50);
});

test("syncing the extra usage again replaces it instead of adding twice", () => {
	const ledger = new UsageLedger();
	ledger.add(usage(1));
	ledger.setExtra([usage(0.5)]);
	ledger.setExtra([usage(0.5), usage(0.25)]);
	assert.equal(ledger.cost, 1.75);
	ledger.reset();
	assert.equal(ledger.cost, 0);
	ledger.setExtra([usage(0.5)]);
	assert.equal(ledger.cost, 0.5);
});
