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
				for (const line of footer.render(width)) {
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

test("shows a second row for statuses and the last run", () => {
	const lines = footerFor(liveState()).render(160);
	assert.equal(lines.length, 2);
	assert.match(lines[1]!, /2 tasks/);
	assert.match(lines[1]!, /84\.2 tok\/s/);
});

test("narrow widths keep the most important facts", () => {
	const line = footerFor(liveState()).render(60)[0]!;
	assert.match(line, /\$1\.23/);
	assert.doesNotMatch(line, /build footer/);
});

test("the model shows in the footer only when enabled", () => {
	assert.doesNotMatch(footerFor(liveState()).render(200).join(""), /claude-opus-5-5/);
	const config = defaultConfig();
	config.footer.model = true;
	assert.match(footerFor(liveState(), config).render(200).join(""), /claude-opus-5-5/);
});

test("nova draws the working directory as a pill", () => {
	const line = footerFor(liveState()).render(160)[0]!;
	assert.ok(line.includes("\ue0b6") && line.includes("\ue0b4"));
});

test("live timer replaces the last run while working", () => {
	const state = liveState();
	state.runStartedAt = 0;
	const lines = footerFor(state, defaultConfig(), () => 42_500).render(160);
	assert.match(lines[0]!, /0:42/);
	assert.doesNotMatch(lines.join("\n"), /tok\/s/);
});
