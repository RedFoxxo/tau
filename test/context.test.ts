import assert from "node:assert/strict";
import { test } from "node:test";
import { barCells, compactionPoint, memoryEstimate } from "../src/core/context.ts";

const base = { window: 1_000_000, provider: "anthropic-team", modelId: "claude-opus-5-5", memoryLoaded: false };

test("pi compacts at window minus the default reserve", () => {
	assert.deepEqual(compactionPoint({ ...base, settings: {} }), { tokens: 1_000_000 - 16_384, source: "pi" });
});

test("per-model reserve override wins over the global one", () => {
	const settings = {
		compaction: { reserveTokens: 20_000, modelOverrides: { "anthropic-team/claude-opus-5-5": { reserveTokens: 400_000 } } },
	};
	assert.equal(compactionPoint({ ...base, settings })?.tokens, 600_000);
});

test("observational memory in ratio mode triggers earlier", () => {
	const settings = { "observational-memory": { compactAfterTokensMode: "ratio" } };
	const measured = { realTokens: 100_000, memoryEstimate: 100_000, overhead: 0 };
	assert.deepEqual(compactionPoint({ ...base, memoryLoaded: true, settings, ...measured }), { tokens: 680_000, source: "memory" });
	// Ignored when the extension is not loaded.
	assert.equal(compactionPoint({ ...base, settings })?.source, "pi");
});

test("observational memory defaults to a fixed 81k trigger", () => {
	assert.equal(compactionPoint({ ...base, memoryLoaded: true, settings: {}, realTokens: 50_000, memoryEstimate: 50_000, overhead: 0 })?.tokens, 81_000);
});

test("no point when compaction is disabled and memory is absent", () => {
	assert.equal(compactionPoint({ ...base, settings: { compaction: { enabled: false } } }), undefined);
	assert.equal(compactionPoint({ ...base, window: 0, settings: {} }), undefined);
});

test("barCells fills with half-cell precision and places the marker", () => {
	assert.deepEqual(barCells(50, 4), ["full", "full", "empty", "empty"]);
	assert.deepEqual(barCells(62.5, 4), ["full", "full", "half", "empty"]);
	assert.deepEqual(barCells(1, 4), ["half", "empty", "empty", "empty"]);
	assert.deepEqual(barCells(0, 4, 75), ["empty", "empty", "marker", "empty"]);
	assert.deepEqual(barCells(100, 3, 100), ["full", "full", "marker"]);
	assert.deepEqual(barCells(10, 0), []);
	assert.deepEqual(barCells(0, 5, 98, 2), ["empty", "empty", "marker", "empty", "empty"]);
});

test("the memory threshold is converted to real tokens: fixed part (prompt, tools) + factor × threshold", () => {
	const base = { window: 1_000_000, provider: "anthropic", modelId: "claude", memoryLoaded: true };
	const settings = { "observational-memory": { compactAfterTokensMode: "ratio", compactAfterTokensRatio: 0.35 } }; // 350k on its estimate
	// No answer yet: nothing to convert with, so no marker.
	assert.equal(compactionPoint({ ...base, settings }), undefined);
	// Young session: real 40k, estimate 5k, fixed part 35k measured at the first answer → 35k + 1 × 350k.
	assert.deepEqual(compactionPoint({ ...base, settings, realTokens: 40_000, memoryEstimate: 5_000, overhead: 35_000 }), { tokens: 385_000, source: "memory" });
	// Long session: real 699k, estimate 398k, fixed part 30k → factor (699k − 30k) / 398k ≈ 1.68 → about 618k.
	const long = compactionPoint({ ...base, settings, realTokens: 699_000, memoryEstimate: 398_000, overhead: 30_000 });
	assert.equal(long?.source, "memory");
	assert.ok(Math.abs(long!.tokens - 618_000) < 2_000, String(long?.tokens));
	// Converted beyond pi's own point: pi's point comes first.
	const late = { "observational-memory": { compactAfterTokensMode: "ratio" } }; // 68 %
	assert.deepEqual(compactionPoint({ ...base, settings: late, realTokens: 699_000, memoryEstimate: 398_000, overhead: 30_000 }), { tokens: 1_000_000 - 16_384, source: "pi" });
});

test("memory estimate: pi's own estimate of each conversation message since the last compaction", () => {
	const msg = (role: string, text: string) => ({ type: "message", id: role + text.length, message: { role, content: [{ type: "text", text }] } });
	const entries = [msg("user", "x".repeat(400)), { type: "compaction", id: "c", firstKeptEntryId: "keep" }, { ...msg("user", "y".repeat(800)), id: "keep" }, msg("assistant", "z".repeat(400)), { type: "custom", id: "om", customType: "om.observations.recorded" }];
	const estimate = memoryEstimate(entries, (m) => Math.ceil(JSON.stringify(m).length / 4));
	assert.ok(estimate > 0);
	const withoutCompaction = memoryEstimate(entries.slice(0, 1), (m) => Math.ceil(JSON.stringify(m).length / 4));
	assert.ok(estimate > withoutCompaction, "counts from the first kept entry on");
	assert.equal(memoryEstimate([{ type: "custom", id: "x", customType: "y" }], () => 99), 0, "custom entries don't count");
});

test("before the first answer the memory threshold can't be placed: hidden unless pi's point comes first anyway", () => {
	const base = { window: 1_000_000, provider: "anthropic-team", modelId: "claude-opus-5-5", memoryLoaded: true };
	const early = { "observational-memory": { compactAfterTokensMode: "ratio", compactAfterTokensRatio: 0.35 } };
	assert.equal(compactionPoint({ ...base, settings: early }), undefined);
	// Its real point is never below its raw threshold, so pi's 600k is certainly first.
	const settings = { ...early, "observational-memory": { compactAfterTokensMode: "ratio" }, compaction: { modelOverrides: { "anthropic-team/claude-opus-5-5": { reserveTokens: 400_000 } } } };
	assert.deepEqual(compactionPoint({ ...base, settings }), { tokens: 600_000, source: "pi" });
});
