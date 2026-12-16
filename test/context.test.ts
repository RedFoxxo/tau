import assert from "node:assert/strict";
import { test } from "node:test";
import { barCells, compactionPoint } from "../src/core/context.ts";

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
