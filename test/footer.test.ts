import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { defaultConfig } from "../src/core/config.ts";
import { footerFor, liveState } from "./fixtures.ts";

test("every line is exactly the requested width", () => {
	for (const preset of ["nova", "calm", "bold", "mono"] as const) {
		for (const icons of ["unicode", "nerd", "ascii"] as const) {
			const config = { ...defaultConfig(), preset, icons };
			const footer = footerFor(liveState(), config);
			for (const width of [10, 40, 80, 120, 200]) {
				for (const line of footer.render(width).filter((l) => l !== "")) {
					assert.equal(visibleWidth(line), width, `${preset}/${icons} @${width}: ${JSON.stringify(line)}`);
				}
			}
		}
	}
});

test("returns the same array while nothing changes", () => {
	const state = liveState();
	const footer = footerFor(state);
	const first = footer.render(120);
	assert.equal(footer.render(120), first);
	state.bump();
	assert.notEqual(footer.render(120), first);
	assert.notEqual(footer.render(100), footer.render(120));
});

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const FOLDER = "\uf4d4";
const BRANCH = "\uf418";
const HOURGLASS = "\uf4e3";
const READY = "\uf4a4";

test("row 1: folder and branch on the left; cost and cache time on the right", () => {
	const [row1] = footerFor(liveState()).render(170).map(plain);
	assert.match(row1!, new RegExp(`^ ${FOLDER}  ~/projects/tau · ${BRANCH}  main · build footer +\\$1\\.23 · ${HOURGLASS}  4:12$`));
});

test("row 2: status on the left; the context bar and its numbers on the right", () => {
	const [, row2] = footerFor(liveState()).render(170).map(plain);
	assert.match(row2!, new RegExp(`^ ${READY}  Ready +[█▌░│]+ 42% · 420k of 1M$`));
});

test("no folder badge: the path is plain text with a full-size icon", () => {
	const [row1] = footerFor(liveState()).render(170);
	assert.ok(!row1!.includes("\ue0b6") && !row1!.includes("\x1b[48;"), "no pill or background");
});

test("extension statuses come after a blank line", () => {
	const lines = footerFor(liveState()).render(170).map(plain);
	assert.equal(lines.length, 4);
	assert.equal(lines[2], "");
	assert.match(lines[3]!, /^ ⏵ 2 tasks/);
	const config = defaultConfig();
	config.footer.statuses = false;
	assert.equal(footerFor(liveState(), config).render(170).length, 2);
});

test("while working: spinner, Working, elapsed time and how to stop", () => {
	const state = liveState();
	state.runStartedAt = 0;
	const [, row2] = footerFor(state, defaultConfig(), () => 42_500).render(170).map(plain);
	assert.match(row2!, /^ \S Working 0:42 · esc to stop +[█▌░│]+ 42%/);
	state.runStartedAt = null;
	state.compactingSince = 40_000;
	state.bump();
	assert.match(footerFor(state, defaultConfig(), () => 42_500).render(170).map(plain)[1]!, /^ \S Compacting 0:02/);
});

test("the spinner animates: different frames over time", () => {
	const state = liveState();
	state.runStartedAt = 0;
	const at = (ms: number) => plain(footerFor(state, defaultConfig(), () => ms).render(170)[1]!).slice(1, 2);
	assert.notEqual(at(0), at(90));
});

test("cache time counts down, turns amber under a minute, then says expired", () => {
	const state = liveState();
	state.cacheClock = { activeAt: 1_000_000 - 4.5 * 60_000, ttlMs: 5 * 60_000 };
	assert.match(plain(footerFor(state).render(170)[0]!), new RegExp(`${HOURGLASS}  0:30$`));
	state.cacheClock = { activeAt: 0, ttlMs: 5 * 60_000 };
	state.bump();
	assert.match(plain(footerFor(state).render(170)[0]!), new RegExp(`${HOURGLASS}  expired$`));
});

test("timestamp-pi's duplicate cache status is hidden while Tau shows its own", () => {
	const lines = footerFor(liveState(), defaultConfig(), () => 0, new Map([["cache-timestamp-pi", "⏳ cache 4:00"], ["bg", "⏵ 2 tasks"]]))
		.render(170)
		.map(plain);
	assert.doesNotMatch(lines.join("\n"), /⏳/);
	assert.match(lines.join("\n"), /2 tasks/);
});

test("details are opt-in and get their own row", () => {
	assert.doesNotMatch(footerFor(liveState()).render(170).map(plain).join("\n"), /in 83k|last reply|cached 96%/);
	const config = defaultConfig();
	config.footer.tokens = true;
	config.footer.cache = true;
	config.footer.lastRun = true;
	const lines = footerFor(liveState(), config).render(170).map(plain);
	assert.match(lines[3]!, /in 83k · out 3\.4k · cached 96%/);
	assert.match(lines[3]!, /last reply 32s · first word 1\.2s · 84 tok\/s · 1 stall 1\.5s$/);
});

test("narrow terminals keep the essentials: folder, cache, status and bar", () => {
	for (const width of [30, 40, 50, 60, 80, 100]) {
		const text = footerFor(liveState()).render(width).map(plain).join("\n");
		for (const [name, pattern] of [
			["folder", /tau/],
			["cache", /4:12/],
			["status", /Ready/],
			["bar", /[█▌░│]+ 42%/],
		] as const) {
			assert.match(text, pattern, `${name} @${width}`);
		}
	}
	assert.doesNotMatch(plain(footerFor(liveState()).render(50)[0]!), /build footer/, "session drops first");
});

test("the compaction marker always shows, but never in the last two cells", () => {
	const state = liveState();
	state.compactionAt = 1_000_000 - 16_384; // pi's default reserve: 98%
	const bar = /([█▌░│]+) \d+%/.exec(plain(footerFor(state).render(170)[1]!))![1]!;
	assert.ok(bar.includes("│"));
	assert.ok(bar.endsWith("░░"), `track after the marker: ${bar}`);
});

test("the model shows in the footer only when enabled", () => {
	assert.doesNotMatch(footerFor(liveState()).render(200).join(""), /claude-opus-5-5/);
	const config = defaultConfig();
	config.footer.model = true;
	assert.match(footerFor(liveState(), config).render(200).join(""), /claude-opus-5-5/);
});

test("context shows once: not in the box border by default", () => {
	assert.equal(defaultConfig().editor.contextBar, false);
	assert.equal(defaultConfig().footer.context, true);
});
