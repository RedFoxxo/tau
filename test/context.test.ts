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
	assert.deepEqual(compactionPoint({ ...base, memoryLoaded: true, settings }), { tokens: 680_000, source: "memory" });
	// Ignored when the extension is not loaded.
	assert.equal(compactionPoint({ ...base, settings })?.source, "pi");
});

test("observational memory defaults to a fixed 81k trigger", () => {
	assert.equal(compactionPoint({ ...base, memoryLoaded: true, settings: {} })?.tokens, 81_000);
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

test("the memory threshold is measured on its own estimate; the marker converts it to real tokens", () => {
	const base = { window: 1_000_000, provider: "anthropic", modelId: "claude", memoryLoaded: true };
	const settings = { "observational-memory": { compactAfterTokensMode: "ratio" } }; // 68 % → 680k on its estimate
	// Real context 699k while the extension estimates 398k: its 680k lies at ~1.19M real, so pi's point comes first.
	assert.deepEqual(compactionPoint({ ...base, settings, realTokens: 699_000, memoryEstimate: 398_000 }), { tokens: 1_000_000 - 16_384, source: "pi" });
	// When both measure alike, the memory threshold stays where it is.
	assert.deepEqual(compactionPoint({ ...base, settings, realTokens: 400_000, memoryEstimate: 400_000 }), { tokens: 680_000, source: "memory" });
	// Estimate half the real size: 300k on its scale is 600k real.
	const early = { "observational-memory": { compactAfterTokensMode: "ratio", compactAfterTokensRatio: 0.3 } };
	assert.deepEqual(compactionPoint({ ...base, settings: early, realTokens: 500_000, memoryEstimate: 250_000 }), { tokens: 600_000, source: "memory" });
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
