import assert from "node:assert/strict";
import { test } from "node:test";
import { fromAnthropicUsage, limitsText, mergeLimits, usageCacheEntry, usageDue, withUsageCacheEntry } from "../src/integrations/limits.ts";
import { getKit } from "../src/ui/design.ts";
import { fakeTheme } from "./fixtures.ts";

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const kit = getKit(fakeTheme(), "nova", "nerd");
const NOW = 1_800_000_000_000;

test("usage endpoint: five_hour and seven_day, null buckets skipped", () => {
	const limits = fromAnthropicUsage(
		{ five_hour: { utilization: 6.0, resets_at: new Date(NOW + 1_800_000).toISOString() }, seven_day: null, seven_day_opus: { utilization: 99 } },
		NOW,
	);
	assert.deepEqual(limits, { observedAt: NOW, windows: [{ key: "5h", used: 6, resetsAt: NOW + 1_800_000 }] });
	assert.equal(fromAnthropicUsage({ error: "nope" }, NOW), undefined);
	assert.equal(fromAnthropicUsage(null, NOW), undefined);
});

test("merging keeps the newest reading of each window", () => {
	const older = { observedAt: 1, windows: [{ key: "5h" as const, used: 10 }, { key: "7d" as const, used: 50 }] };
	const newer = { observedAt: 2, windows: [{ key: "5h" as const, used: 20 }] };
	assert.deepEqual(mergeLimits(older, newer).windows, [
		{ key: "5h", used: 20 },
		{ key: "7d", used: 50 },
	]);
	assert.equal(mergeLimits(undefined, newer), newer);
});

test("footer text: quiet below 80 %, the reset time once a window is nearly full", () => {
	const limits = { observedAt: NOW, windows: [{ key: "5h" as const, used: 34.4, resetsAt: NOW + 3_600_000 }, { key: "7d" as const, used: 61 }] };
	assert.equal(plain(limitsText(kit, limits, NOW)), "5h 34% · 7d 61%");
	const hot = { observedAt: NOW, windows: [{ key: "5h" as const, used: 92, resetsAt: NOW + 48 * 60_000 }, { key: "7d" as const, used: 97, resetsAt: NOW + 86_400_000 * 2 + 3_600_000 }] };
	assert.equal(plain(limitsText(kit, hot, NOW)), "5h 92% ↻0:48 · 7d 97% ↻2d");
	assert.notEqual(limitsText(kit, hot, NOW), plain(limitsText(kit, hot, NOW)), "coloured");
});

test("a window whose reset has passed starts again from 0 %", () => {
	const limits = { observedAt: NOW - 10_000_000, windows: [{ key: "5h" as const, used: 88, resetsAt: NOW - 1 }] };
	assert.equal(plain(limitsText(kit, limits, NOW)), "5h 0%");
});

test("the usage endpoint is asked at most once a minute after answers, and on every 5-minute tick", () => {
	assert.equal(usageDue(undefined, NOW, "answer"), true, "never asked: ask");
	assert.equal(usageDue(NOW - 30_000, NOW, "answer"), false, "asked 30 s ago: wait");
	assert.equal(usageDue(NOW - 61_000, NOW, "answer"), true);
	// Shared by all windows: a tick asks only when no window asked in the last ~5 minutes.
	assert.equal(usageDue(NOW - 30_000, NOW, "tick"), false, "another window asked 30 s ago");
	assert.equal(usageDue(NOW - 5 * 60_000, NOW, "tick"), true);
});

test("usage cache shared by all pi windows: one entry per login, last reading, when asked, pause", () => {
	const reading = { observedAt: NOW - 1_000, windows: [{ key: "5h" as const, used: 34 }] };
	let file: unknown = undefined;
	assert.deepEqual(usageCacheEntry(file, "anthropic-team"), {});
	file = withUsageCacheEntry(file, "anthropic-team", { askedAt: NOW - 2_000 });
	file = withUsageCacheEntry(file, "anthropic-team", { limits: reading });
	file = withUsageCacheEntry(file, "anthropic", { pausedUntil: NOW + 900_000 });
	assert.deepEqual(usageCacheEntry(file, "anthropic-team"), { askedAt: NOW - 2_000, limits: reading });
	assert.deepEqual(usageCacheEntry(file, "anthropic"), { pausedUntil: NOW + 900_000 });
	// Survives a JSON round trip (it is a file), and junk is ignored.
	assert.deepEqual(usageCacheEntry(JSON.parse(JSON.stringify(file)), "anthropic-team").limits, reading);
	assert.deepEqual(usageCacheEntry({ "anthropic-team": { askedAt: "x", limits: { windows: 3 } } }, "anthropic-team"), {});
	assert.deepEqual(usageCacheEntry("garbage", "anthropic-team"), {});
});
