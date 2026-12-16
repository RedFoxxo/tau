import assert from "node:assert/strict";
import { test } from "node:test";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { defaultConfig } from "../src/core/config.ts";
import { TauHeader } from "../src/ui/header.ts";
import { fakeTheme, liveState } from "./fixtures.ts";

const measure = { width: visibleWidth, truncate: (p: string, w: number) => truncateToWidth(p, w, "…") };
const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

function header(quiet = true) {
	const state = liveState();
	state.quietStartup = quiet;
	return new TauHeader(fakeTheme(), () => ({ ...defaultConfig(), icons: "unicode" as const }), measure, "1.10.0", state);
}

test("every header line fits the width", () => {
	for (const width of [20, 60, 110, 200]) {
		for (const line of header().render(width)) assert.ok(visibleWidth(line) <= width, `@${width}: ${strip(line)}`);
	}
});

test("loaded resources sit in quiet cards side by side, every name in columns", () => {
	const raw = header().render(110);
	const lines = raw.map(strip);
	const text = lines.join("\n");
	assert.ok(lines.some((l) => (l.match(/╭/g) ?? []).length === 2), "two cards share a row");
	assert.match(text, /╭─ ✦ skills 19 ─/);
	assert.match(text, /angular {2,}/);
	for (const name of ["targetprocess", "timestamp-pi", "/review-loop", "AGENTS.md"]) assert.match(text, new RegExp(name));
	assert.doesNotMatch(raw.join(""), /\x1b\[48;/, "no background fill");
	assert.ok(lines.length < 22, `compact: ${lines.length} lines`);
});

test("narrow terminals stack the cards in one column", () => {
	const lines = header().render(50).map(strip);
	assert.ok(lines.every((l) => (l.match(/╭/g) ?? []).length <= 1));
});

test("without quietStartup the card is left to pi", () => {
	assert.doesNotMatch(header(false).render(110).map(strip).join("\n"), /loaded/);
});
