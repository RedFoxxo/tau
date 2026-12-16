import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { compactionLine } from "../src/ui/compaction.ts";
import { getKit } from "../src/ui/design.ts";
import { fakeTheme } from "./fixtures.ts";

const kit = getKit(fakeTheme(), "nova", "nerd");
const plain = (s: string) => s.replace(/\x1b\[[0-9;:]*m/g, "");
const at = new Date(2026, 11, 16, 14, 32).getTime();

test("collapsed compaction: one divider line with icon, size, time and the expand hint, exactly the width", () => {
	const line = compactionLine(kit, { tokensBefore: 728_389, at }, 80, false, "ctrl+o");
	assert.equal(visibleWidth(line), 80);
	assert.match(plain(line), /^ \S+ {2}compacted · 728k tokens · 14:32 ─+ ctrl\+o to read $/u);
});

test("expanded compaction: no hint, the rule runs to the edge", () => {
	const line = compactionLine(kit, { tokensBefore: 728_389, at }, 60, true, "ctrl+o");
	assert.equal(visibleWidth(line), 60);
	assert.match(plain(line), /14:32 ─+$/);
});

test("narrow: the hint goes first, then the line is cut", () => {
	assert.ok(!plain(compactionLine(kit, { tokensBefore: 728_389, at }, 40, false, "ctrl+o")).includes("ctrl+o"));
	assert.equal(visibleWidth(compactionLine(kit, { tokensBefore: 728_389, at }, 12, false, "ctrl+o")), 12);
});

test("no time known: the time is left out", () => {
	assert.match(plain(compactionLine(kit, { tokensBefore: 5_000 }, 60, true, "ctrl+o")), /compacted · 5k tokens ─/);
});
