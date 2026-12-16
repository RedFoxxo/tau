import assert from "node:assert/strict";
import { test } from "node:test";
import {
	contextLevel,
	formatClock,
	formatCost,
	formatDuration,
	formatTokens,
	meter,
	smoothMeter,
	shortenPath,
} from "../src/core/format.ts";

test("formatTokens scales units", () => {
	assert.equal(formatTokens(0), "0");
	assert.equal(formatTokens(999), "999");
	assert.equal(formatTokens(1_000), "1k");
	assert.equal(formatTokens(1_234), "1.2k");
	assert.equal(formatTokens(45_600), "46k");
	assert.equal(formatTokens(1_200_000), "1.2M");
	assert.equal(formatTokens(Number.NaN), "0");
});

test("formatCost picks precision by size", () => {
	assert.equal(formatCost(0), "$0");
	assert.equal(formatCost(0.0042), "$0.004");
	assert.equal(formatCost(1.234), "$1.23");
	assert.equal(formatCost(123.4), "$123");
});

test("formatDuration and formatClock", () => {
	assert.equal(formatDuration(420), "420ms");
	assert.equal(formatDuration(4_200), "4.2s");
	assert.equal(formatDuration(185_000), "3m05s");
	assert.equal(formatDuration(3_720_000), "1h02m");
	assert.equal(formatClock(42_000), "0:42");
	assert.equal(formatClock(3_723_000), "1:02:03");
});

test("shortenPath replaces home and keeps the tail", () => {
	assert.equal(shortenPath("/home/me/tau", "/home/me"), "~/tau");
	assert.equal(shortenPath("/home/meow/x", "/home/me"), "/home/meow/x");
	assert.equal(shortenPath("/a/very/long/path/to/some/project", undefined, 20), "…/to/some/project");
});

test("contextLevel thresholds", () => {
	assert.equal(contextLevel(10), "ok");
	assert.equal(contextLevel(70), "warn");
	assert.equal(contextLevel(95), "high");
});

test("meter fills proportionally and shows any usage", () => {
	assert.deepEqual(meter(50, 8, "#", "-"), { filled: "####", rest: "----" });
	assert.deepEqual(meter(1, 8, "#", "-"), { filled: "#", rest: "-------" });
	assert.deepEqual(meter(150, 4, "#", "-"), { filled: "####", rest: "" });
});

test("smoothMeter uses half cells", () => {
	assert.deepEqual(smoothMeter(0, 8), { full: 0, half: false });
	assert.deepEqual(smoothMeter(1, 8), { full: 0, half: true });
	assert.deepEqual(smoothMeter(50, 8), { full: 4, half: false });
	assert.deepEqual(smoothMeter(56.25, 8), { full: 4, half: true });
	assert.deepEqual(smoothMeter(100, 8), { full: 8, half: false });
});
