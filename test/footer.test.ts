import assert from "node:assert/strict";
import { test } from "node:test";
import { THEME_IDS } from "../src/themes/catalogue.ts";
import { visibleWidth } from "@earendil-works/pi-tui";
import { defaultConfig } from "../src/core/config.ts";
import { footerFor, liveState } from "./fixtures.ts";
import { WAIT_TICK_MS } from "../src/ui/footer.ts";

test("every line is exactly the requested width", () => {
	for (const preset of THEME_IDS) {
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
const FLAME = "\uf490"; // oct-flame, the same Octicons family as the folder
const SNOW = "\u{f0717}";
/** The status dot: the same glyph whatever Tau is doing, only its colour changes; folder-sized (fa-circle). */
const DOT = "\uf111";

test("row 1: folder and branch on the left; cost and cache time on the right", () => {
	const [row1] = footerFor(liveState()).render(170).map(plain);
	assert.match(row1!, new RegExp(`^ ${FOLDER}  ~/projects/tau · ${BRANCH} main · build footer +\\$1\\.23 · ${FLAME} 4:12$`, "u"));
});

test("row 1 right side: subscription limits first, then cost, then cache", () => {
	const state = liveState();
	state.limits = { observedAt: 1_000_000, windows: [{ key: "5h", used: 34 }, { key: "7d", used: 61 }] };
	const [row1] = footerFor(state).render(170).map(plain);
	assert.match(row1!, new RegExp(`5h 34% · 7d 61% · \\$1\\.23 · ${FLAME} 4:12$`, "u"));
});

test("row 2: status on the left; the context bar and its numbers on the right", () => {
	const [, row2] = footerFor(liveState()).render(170).map(plain);
	assert.match(row2!, new RegExp(`^ ${DOT}  Ready +[𜴳🯦┃]+ 42% · 420k/1M$`, "u"));
});

test("the status word lines up under the path in every state", () => {
	const column = (row: string, word: string) => row.indexOf(word);
	const state = liveState();
	const [row1, ready] = footerFor(state, defaultConfig(), () => 42_500).render(170).map(plain);
	const pathAt = column(row1!, "~/projects");
	assert.equal(column(ready!, "Ready"), pathAt, "Ready");
	state.runStartedAt = 0;
	state.bump();
	assert.equal(column(footerFor(state, defaultConfig(), () => 42_500).render(170).map(plain)[1]!, "Working"), pathAt, "Working");
	state.runStartedAt = null;
	state.compactingSince = 40_000;
	state.bump();
	assert.equal(column(footerFor(state, defaultConfig(), () => 42_500).render(170).map(plain)[1]!, "Compacting"), pathAt, "Compacting");
});

test("whatever the spinner's width, Working starts under the path (every look and icon set)", () => {
	for (const preset of THEME_IDS) {
		for (const icons of ["unicode", "nerd", "ascii"] as const) {
			const config = { ...defaultConfig(), preset, icons };
			const state = liveState();
			state.runStartedAt = 0;
			for (const ms of [0, 80, 160, 240, 320]) {
				const [row1, row2] = footerFor(state, config, () => ms).render(170).map(plain);
				assert.equal([...row2!].indexOf("W"), [...row1!].indexOf("~"), `${preset}/${icons} @${ms}: ${row2}`);
			}
		}
	}
});

test("no folder badge: the path is plain text with a full-size icon", () => {
	const [row1] = footerFor(liveState()).render(170);
	assert.ok(!row1!.includes("\ue0b6") && !row1!.includes("\x1b[48;"), "no pill or background");
});

test("the footer is always exactly two rows, whatever other extensions report", () => {
	const many = new Map([["bg", "⏵ 2 tasks"], ["sub", "subagent running"], ["x", "something"]]);
	assert.equal(footerFor(liveState(), defaultConfig(), () => 0, many).render(170).length, 2);
	assert.equal(footerFor(liveState(), defaultConfig(), () => 0, new Map()).render(170).length, 2);
});

test("while working: spinner, Working, elapsed time and how to stop", () => {
	const state = liveState();
	state.runStartedAt = 0;
	const [, row2] = footerFor(state, defaultConfig(), () => 42_500).render(170).map(plain);
	assert.match(row2!, /^ [\u2800-\u28ff]{2} Working 0:42 +[𜴳🯦┃]+ 42%/u, "no standing Esc hint");
	state.runStartedAt = null;
	state.compactingSince = 40_000;
	state.bump();
	assert.match(footerFor(state, defaultConfig(), () => 42_500).render(170).map(plain)[1]!, /^ [\u2800-\u28ff]{2} Compacting 0:02/u);
});

test("the working line animates: the comet turns, light moves across the word", () => {
	const state = liveState();
	state.runStartedAt = 0;
	const at = (ms: number) => plain(footerFor(state, defaultConfig(), () => ms).render(170)[1]!);
	assert.notEqual(at(0).slice(0, 3), at(90).slice(0, 3), "the comet moved");
	assert.equal(at(0).slice(3), at(90).slice(3), "the words stay put");
	const raw = (ms: number) => footerFor(state, defaultConfig(), () => ms).render(170)[1]!.replace(/[\u2800-\u28ff]/gu, "");
	assert.notEqual(raw(0), raw(90), "the shimmer moved too");
});

test("ready is still: the dot does not move or change over time", () => {
	const state = liveState();
	const at = (ms: number) => footerFor(state, defaultConfig(), () => ms).render(170)[1]!;
	assert.match(plain(at(0)), /^ \uf111  Ready/u);
	assert.equal(at(0), at(90));
});

test("only after the first Esc a hint says to press it again", () => {
	const state = liveState();
	state.runStartedAt = 0;
	state.escArmedUntil = 1_000_000 + 1_000; // wallNow in fixtures is 1_000_000
	assert.match(plain(footerFor(state, defaultConfig(), () => 5_000).render(170)[1]!), /esc again to stop/);
	state.escArmedUntil = 0;
	state.bump();
	assert.doesNotMatch(plain(footerFor(state, defaultConfig(), () => 5_000).render(170)[1]!), /esc/);
});

test("a narrow footer drops token numbers before the running jobs and servers", () => {
	const state = liveState();
	state.runStartedAt = 0;
	state.recap = { jobs: 1, services: 1, agents: 0 };
	const row2 = plain(footerFor(state, defaultConfig(), () => 5_000).render(66)[1]!);
	assert.match(row2, /1 job · \S 1 server/u, `kept: ${row2}`);
	assert.doesNotMatch(row2, /420k\/1M/, "the details go first");
});

test("cache: a flame with the time left while warm, a snowflake once it went cold", () => {
	const state = liveState();
	state.cacheClock = { activeAt: 1_000_000 - 4.5 * 60_000, ttlMs: 5 * 60_000 };
	assert.match(plain(footerFor(state).render(170)[0]!), new RegExp(`${FLAME} 0:30$`, "u"));
	state.cacheClock = { activeAt: 0, ttlMs: 5 * 60_000 };
	state.bump();
	assert.match(plain(footerFor(state).render(170)[0]!), new RegExp(`${SNOW} cold$`, "u"));
});

test("details are opt-in and get their own row", () => {
	assert.doesNotMatch(footerFor(liveState()).render(170).map(plain).join("\n"), /in 83k|last reply|cached 96%/);
	const config = defaultConfig();
	config.footer.tokens = true;
	config.footer.cache = true;
	config.footer.lastRun = true;
	const lines = footerFor(liveState(), config).render(170).map(plain);
	assert.equal(lines[2], "");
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
			["bar", /[𜴳🯦┃]+ 42%/u],
		] as const) {
			assert.match(text, pattern, `${name} @${width}`);
		}
	}
	assert.match(plain(footerFor(liveState()).render(50)[0]!), /build footer/, "row 1 splits before anything is dropped");
	assert.doesNotMatch(plain(footerFor(liveState()).render(30)[0]!), /build footer/, "too narrow even alone: the session drops first");
});

test("the compaction marker always shows, but never in the last two cells", () => {
	const state = liveState();
	state.compactionAt = 1_000_000 - 16_384; // pi's default reserve: 98%
	const bar = /([𜴳🯦┃]+) \d+%/u.exec(plain(footerFor(state).render(170)[1]!))![1]!;
	assert.ok(bar.includes("┃"));
	assert.ok(bar.endsWith("𜴳𜴳"), `track after the marker: ${bar}`);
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

test("the footer recaps running background work next to the status", () => {
	const state = liveState();
	state.recap = { jobs: 2, services: 1, agents: 1 };
	const [, row2] = footerFor(state).render(170).map(plain);
	assert.match(row2!, new RegExp(`^ ${DOT}  Waiting · \\S  1 agent · \\S 2 jobs · \\S 1 server +[𜴳🯦┃]+`, "u"));
	state.recap = { jobs: 0, services: 2, agents: 0 };
	state.bump();
	assert.match(footerFor(state).render(170).map(plain)[1]!, /Ready · \S 2 servers +/u, "servers only");
});

test("idle with agents or jobs running: Waiting, its dot breathing, the word under the path", () => {
	for (const recap of [{ jobs: 0, services: 0, agents: 1 }, { jobs: 1, services: 0, agents: 0 }]) {
		const state = liveState();
		state.recap = recap;
		const at = (ms: number) => footerFor(state, defaultConfig(), () => ms).render(170);
		const [row1, row2] = at(0).map(plain);
		assert.match(row2!, new RegExp(`^ ${DOT}  Waiting`, "u"), JSON.stringify(recap));
		assert.equal(row2!.indexOf("Waiting"), row1!.indexOf("~/projects"), "lines up under the path");
		assert.equal(plain(at(0)[1]!), plain(at(1_500)[1]!), "same text");
		assert.notEqual(at(0)[1], at(1_500)[1], "half a breath later the dot is another colour");
	}
});

test("the waiting dot breathes smoothly: a new shade on every redraw, as often as the working spinner", () => {
	assert.ok(WAIT_TICK_MS <= 80, `redraws at least every 80 ms (${WAIT_TICK_MS} ms)`);
	const state = liveState();
	state.recap = { jobs: 0, services: 0, agents: 1 };
	const dot = (ms: number) => footerFor(state, defaultConfig(), () => ms).render(170)[1]!;
	// Every redraw over a whole 3 s breath, except where the breath turns: a new colour each time.
	let same = 0;
	for (let ms = 0; ms < 3_000; ms += WAIT_TICK_MS) if (dot(ms) === dot(ms + WAIT_TICK_MS)) same++;
	assert.ok(same <= 4, `${same} redraws in a breath left the dot as it was`);
});

test("a running agent does not make Working say Waiting", () => {
	const state = liveState();
	state.runStartedAt = 0;
	state.recap = { jobs: 0, services: 0, agents: 2 };
	assert.match(plain(footerFor(state, defaultConfig(), () => 5_000).render(170)[1]!), /Working 0:05 · \S  2 agents/u);
});

test("when the place and the spend don't fit on one row, the spend gets a row of its own (nothing dropped)", () => {
	const state = liveState();
	state.cwd = "/home/me/Repos/mamami-ai/apps/very/long/project/path/tau";
	state.sessionName = "a really long session name about footer rows";
	state.limits = { observedAt: 1_000_000, windows: [{ key: "5h", used: 34 }, { key: "7d", used: 61 }] };
	const rows = footerFor(state).render(100).map((r) => plain(r).trimEnd());
	assert.equal(rows.length, 3, rows.join("\n"));
	assert.match(rows[0]!, /a really long session name about footer rows$/, "row 1 keeps everything about the place");
	assert.match(rows[1]!, new RegExp(`^ +5h 34% · 7d 61% · \\$1\\.23 · ${FLAME} 4:12$`, "u"), "row 2: right-aligned limits, cost, cache");
	assert.match(rows[2]!, /Ready/);
	assert.equal(footerFor(liveState()).render(170).length, 2, "two rows when it all fits");
});

test("amber means 'act now': cost, branch and the compaction marker stay out of it at rest", async () => {
	const { getKit } = await import("../src/ui/design.ts");
	const { fakeTheme } = await import("./fixtures.ts");
	const { slimBar } = await import("../src/ui/bar.ts");
	const kit = getKit(fakeTheme(), "nova", "nerd");
	const open = (paint: (t: string) => string) => paint("x").split("x")[0]!;
	const amber = open(kit.paint.warning);
	const violet = open(kit.paint.secondary);
	const state = liveState();
	state.compactionAt = 600_000;
	const text = footerFor(state).render(160).join("\n");
	assert.ok(text.includes("$1.23"));
	assert.ok(!text.includes(amber), "nothing amber in a calm footer");
	// The context bar's cyan→violet fill may use violet; the branch may not.
	assert.ok(!text.includes(`${violet}${BRANCH}`) && !text.includes(`${violet}${BRANCH} main`), "violet is the assistant's colour, not the branch's");
	const bar = slimBar(kit, 20, 30, "ok", 60).styled;
	assert.ok(!bar.includes(amber), "the compaction marker is not amber");
});

test("the reset countdown of a nearly full limit window moves on without another state change", () => {
	const state = liveState();
	state.limits = { observedAt: 1_000_000, windows: [{ key: "5h", used: 92, resetsAt: 1_000_000 + 48 * 60_000 }] };
	let wall = 1_000_000;
	const footer = footerFor(state, defaultConfig(), () => 0, undefined, () => wall);
	const first = footer.render(200).map(plain).join("\n");
	wall += 120_000;
	const later = footer.render(200).map(plain).join("\n");
	assert.match(first, /↻0:48/);
	assert.match(later, /↻0:46/);
});
