import assert from "node:assert/strict";
import { test } from "node:test";
import { fromAnthropicHeaders, fromAnthropicUsage, limitsText, mergeLimits } from "../src/integrations/limits.ts";
import { getKit } from "../src/ui/design.ts";
import { fakeTheme } from "./fixtures.ts";

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const kit = getKit(fakeTheme(), "nova", "nerd");
const NOW = 1_800_000_000_000;

test("headers: 5-hour and 7-day utilization with their resets (fractions or percents)", () => {
	const limits = fromAnthropicHeaders(
		{
			"anthropic-ratelimit-unified-5h-utilization": "0.34",
			"anthropic-ratelimit-unified-5h-reset": String(NOW / 1000 + 3_600),
			"anthropic-ratelimit-unified-7d-utilization": "61",
			"anthropic-ratelimit-unified-7d-reset": String(NOW / 1000 + 86_400 * 3),
			"content-type": "text/event-stream",
		},
		NOW,
	);
	assert.deepEqual(limits, {
		observedAt: NOW,
		windows: [
			{ key: "5h", used: 34, resetsAt: NOW + 3_600_000 },
			{ key: "7d", used: 61, resetsAt: NOW + 86_400_000 * 3 },
		],
	});
	assert.equal(fromAnthropicHeaders({ "content-type": "x" }, NOW), undefined, "API keys get no such headers");
});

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
