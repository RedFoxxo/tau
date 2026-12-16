import assert from "node:assert/strict";
import { test } from "node:test";
import { UsageLedger } from "../src/core/ledger.ts";
import { RunTracker } from "../src/core/telemetry.ts";

test("measures ttft, tps and duration", () => {
	const t = new RunTracker();
	t.start(0);
	t.delta(500); // first token
	t.delta(600);
	t.messageEnd(2_500, 100); // 100 tokens over 2s of streaming
	const s = t.finish(3_000);
	assert.ok(s);
	assert.equal(s.ttftMs, 500);
	assert.equal(s.tps, 50);
	assert.equal(s.durationMs, 3_000);
	assert.equal(s.stalls, 0);
	assert.equal(t.running, false);
});

test("counts a long gap as one stall", () => {
	const t = new RunTracker();
	t.start(0);
	t.delta(100);
	t.delta(1_300); // 1.2s gap
	t.delta(2_600); // still stalled: same stall, more time
	t.delta(2_700);
	t.messageEnd(2_800, 10);
	const s = t.finish(2_800);
	assert.ok(s);
	assert.equal(s.stalls, 1);
	assert.equal(s.stallMs, 2_500);
});

test("tool-call turns: streaming time excludes tool execution", () => {
	const t = new RunTracker();
	t.start(0);
	t.delta(100);
	t.messageEnd(1_100, 20); // 1s streaming
	// tool runs for 5s here
	t.delta(6_100);
	t.messageEnd(7_100, 20); // 1s streaming
	const s = t.finish(7_200);
	assert.ok(s);
	assert.equal(s.tps, 20);
	assert.equal(s.ttftMs, 100);
});

test("hides tps for tiny replies instead of reporting noise", () => {
	const t = new RunTracker();
	t.start(0);
	t.delta(700);
	t.messageEnd(710, 4); // 4 tokens in one 10ms chunk
	const s = t.finish(760);
	assert.ok(s);
	assert.equal(s.tps, null);
	assert.equal(s.ttftMs, 700);
});

test("returns undefined when no run is active and null tps without output", () => {
	const t = new RunTracker();
	assert.equal(t.finish(10), undefined);
	t.start(0);
	const s = t.finish(10);
	assert.ok(s);
	assert.equal(s.tps, null);
	assert.equal(s.ttftMs, null);
});

test("ledger accumulates usage and tracks the latest cache hit", () => {
	const l = new UsageLedger();
	l.add({ input: 100, output: 50, cacheRead: 0, cacheWrite: 900, cost: { total: 0.01 } });
	l.add({ input: 100, output: 50, cacheRead: 900, cacheWrite: 0, cost: { total: 0.002 } });
	l.add(undefined);
	assert.equal(l.input, 200);
	assert.equal(l.output, 100);
	assert.equal(l.cacheRead, 900);
	assert.equal(l.lastCacheHit, 0.9);
	assert.ok(Math.abs(l.cost - 0.012) < 1e-9);
	l.reset();
	assert.equal(l.lastCacheHit, null);
});
