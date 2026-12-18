import assert from "node:assert/strict";
import { test } from "node:test";
import { fromAnthropicHeaders, fromAnthropicUsage, LimitsRouter, limitsText, mergeLimits, usageCacheEntry, usageDue, withUsageCacheEntry } from "../src/integrations/limits.ts";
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
		{ key: "7d", used: 50, observedAt: 1 },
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

test("the usage endpoint is asked on every 5-minute tick, shared by all windows", () => {
	assert.equal(usageDue(undefined, NOW), true, "never asked: ask");
	assert.equal(usageDue(NOW - 30_000, NOW), false, "another window asked 30 s ago");
	assert.equal(usageDue(NOW - 5 * 60_000, NOW), true);
});

test("a stale window never overwrites a fresher one, even when it sits in a newer reading", () => {
	const fresh = { observedAt: 2_000, windows: [{ key: "5h" as const, used: 50 }, { key: "7d" as const, used: 10 }] };
	// A later reading that carries only the 7-day window (headers) must keep the 5-hour value of 2 000.
	const partial = { observedAt: 3_000, windows: [{ key: "7d" as const, used: 11 }] };
	const merged = mergeLimits(fresh, partial);
	assert.equal(merged.observedAt, 3_000);
	assert.deepEqual(merged.windows.map((w) => [w.key, w.used]), [["5h", 50], ["7d", 11]]);
	// Merging that result with an older poll that has both windows: the poll loses on both.
	const poll = { observedAt: 2_500, windows: [{ key: "5h" as const, used: 40 }, { key: "7d" as const, used: 9 }] };
	const again = mergeLimits(merged, poll);
	assert.deepEqual(again.windows.map((w) => [w.key, w.used]), [["5h", 40], ["7d", 11]]);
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
	assert.equal(usageCacheEntry(withUsageCacheEntry(file, "anthropic-team", { org: "cc42" }), "anthropic-team").org, "cc42");
});

test("answer headers: fractions become percents, reset seconds become ms", () => {
	const limits = fromAnthropicHeaders(
		{
			"anthropic-ratelimit-unified-5h-utilization": "0.35",
			"anthropic-ratelimit-unified-5h-reset": "1800003600",
			"anthropic-ratelimit-unified-7d-utilization": "1",
		},
		NOW,
	);
	assert.deepEqual(limits, { observedAt: NOW, windows: [{ key: "5h", used: 35, resetsAt: 1_800_003_600_000 }, { key: "7d", used: 100 }] });
	assert.equal(fromAnthropicHeaders({ "content-type": "text/event-stream" }, NOW), undefined, "API keys: no reading");
});

const TEAM = "cc420278-team";
const PERSONAL = "081986d4-personal";
const headers = (org: string, five: string) => ({ "anthropic-organization-id": org, "anthropic-ratelimit-unified-5h-utilization": five });

test("limits router: learns a login's organisation from a lone request, then shows only that organisation's readings", () => {
	const router = new LimitsRouter();
	router.request("claude-opus-5-5", NOW);
	router.response(headers(TEAM, "0.35"), NOW);
	assert.equal(router.limitsFor("anthropic-team"), undefined, "organisation not known yet");
	assert.equal(router.stream("anthropic-team", "claude-opus-5-5"), true, "learned");
	assert.equal(router.orgFor("anthropic-team"), TEAM);
	assert.equal(router.limitsFor("anthropic-team")?.windows[0]?.used, 35);
	// The memory extension's Haiku call on the personal login: stored under its own organisation.
	router.request("claude-haiku-5-5", NOW + 1);
	router.response(headers(PERSONAL, "0.07"), NOW + 1);
	router.stream("anthropic", "claude-haiku-5-5");
	assert.equal(router.limitsFor("anthropic-team")?.windows[0]?.used, 35, "never mixed with the other login");
	assert.equal(router.limitsFor("anthropic")?.windows[0]?.used, 7);
});

test("limits router: overlapping requests teach nothing, but their readings still count once the organisation is known", () => {
	const router = new LimitsRouter();
	router.request("claude-opus-5-5", NOW);
	router.request("claude-haiku-5-5", NOW);
	router.response(headers(PERSONAL, "0.07"), NOW);
	assert.equal(router.stream("anthropic-team", "claude-opus-5-5"), false, "two in flight: unknown whose headers these were");
	assert.equal(router.orgFor("anthropic-team"), undefined);
	router.setOrg("anthropic", PERSONAL); // e.g. from the shared file
	assert.equal(router.limitsFor("anthropic")?.windows[0]?.used, 7);
	// A request that never got an answer stops counting after two minutes.
	router.request("claude-opus-5-5", NOW + 200_000);
	router.response(headers(TEAM, "0.36"), NOW + 200_000);
	assert.equal(router.stream("anthropic-team", "claude-opus-5-5"), true);
});

test("limits router: the stream event must be for the model of the lone request", () => {
	const router = new LimitsRouter();
	router.request("claude-opus-5-5", NOW);
	router.response(headers(TEAM, "0.35"), NOW);
	assert.equal(router.stream("anthropic", "claude-haiku-5-5"), false, "an earlier stream still running");
	assert.equal(router.stream("anthropic-team", "claude-opus-5-5"), true);
});
