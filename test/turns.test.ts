import assert from "node:assert/strict";
import { test } from "node:test";
import { getKit } from "../src/ui/design.ts";
import { clockTime, modelLabel, turnHeader, TURN_END_ENTRY, TURN_ENTRY, turnDurations, TurnHeaderComponent } from "../src/ui/turns.ts";
import { fakeTheme } from "./fixtures.ts";

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const kit = getKit(fakeTheme(), "nova", "nerd");
const at = new Date(2026, 11, 16, 13, 31, 5).getTime();

test("the model's family as the speaker's name", () => {
	assert.equal(modelLabel("claude-opus-5-5"), "claude");
	assert.equal(modelLabel("gpt-5.2-codex"), "gpt");
	assert.equal(modelLabel(undefined), "assistant");
});

test("local clock time, hours and minutes", () => {
	assert.equal(clockTime(at), "13:31");
});

test("the header: speaker, start time, and how long the answer took once known", () => {
	assert.match(plain(turnHeader(kit, { at, model: "claude-opus-5-5", provider: "anthropic" }, undefined)), /^ \S+ {2}claude · 13:31$/u);
	assert.match(plain(turnHeader(kit, { at, model: "claude-opus-5-5", provider: "anthropic" }, 4_200)), /claude · 13:31 · 4\.2s$/);
});

test("durations come back from the saved end entries", () => {
	const entries = [
		{ type: "custom", customType: TURN_ENTRY, data: { at, model: "m" } },
		{ type: "custom", customType: TURN_END_ENTRY, data: { at, durationMs: 4_200 } },
		{ type: "custom", customType: TURN_END_ENTRY, data: { at: "bad" } },
	];
	assert.deepEqual([...turnDurations(entries)], [[at, 4_200]]);
});

test("memory steps of an answer show under its header only when expanded", () => {
	const turn = { at, model: "claude-opus-5-5", provider: "anthropic" };
	const steps = [{ headline: "3 observations saved", items: [{ text: "User prefers Lua config", important: true }] }];
	const collapsed = new TurnHeaderComponent(() => kit, turn, () => 4_200, () => steps, false).render(80).map(plain);
	assert.equal(collapsed.length, 1, "collapsed: just the header");
	const expanded = new TurnHeaderComponent(() => kit, turn, () => 4_200, () => steps, true).render(80).map(plain);
	assert.match(expanded[0]!, /claude · 13:31 · 4\.2s$/);
	assert.ok(expanded.some((l) => /memory · 3 observations saved/.test(l)));
	assert.ok(expanded.some((l) => /User prefers Lua config/.test(l)));
	const none = new TurnHeaderComponent(() => kit, turn, () => 4_200, () => [], true).render(80);
	assert.equal(none.length, 1, "no steps: nothing extra");
});
