import assert from "node:assert/strict";
import { test } from "node:test";
import { colorToOklch, rgbColor, visibleWidth } from "@earendil-works/pi-tui";
import { todoBar } from "../src/ui/bar.ts";
import { getKit } from "../src/ui/design.ts";
import { fakeTheme } from "./fixtures.ts";

const ascii = getKit(fakeTheme(), "nova", "ascii");

test("todo bar: done, then what is in progress, then what is left", () => {
	assert.equal(todoBar(ascii, { done: 8, active: 1, total: 17 }, 20).plain, "=========~..........", "8/17 done is 9 cells, 1 in progress 1");
	assert.equal(todoBar(ascii, { done: 0, active: 3, total: 17 }, 20).plain, "~~~~................");
	assert.equal(todoBar(ascii, { done: 1, active: 1, total: 40 }, 20).plain, "=~..................", "a started or finished todo always shows, even 1 of 40");
	assert.equal(todoBar(ascii, { done: 3, active: 0, total: 3 }, 20).plain, "====================");
	assert.equal(todoBar(ascii, { done: 19, active: 1, total: 20 }, 20).plain, "===================~", "in progress never pushed off the end");
});

test("todo bar: the in-progress cells have their own colour, distinct from the fill and the track", () => {
	const theme = { ...fakeTheme(), getColorMode: () => "truecolor" as const };
	const k = getKit(theme as never, "nova", "nerd");
	const bar = todoBar(k, { done: 10, active: 5, total: 20 }, 20);
	assert.equal(visibleWidth(bar.styled), 20);
	// The colour each cell is drawn in.
	const colours: string[] = [];
	let current = "";
	for (const part of bar.styled.split(/(\x1b\[[0-9;]*m)/)) {
		const m = part.match(/^\x1b\[38;2;(\d+;\d+;\d+)m$/);
		if (m) current = m[1]!;
		else if (!part.startsWith("\x1b")) for (const _ of part) colours.push(current);
	}
	const activeColour = colours[10]!;
	assert.equal(colours.slice(10, 15).every((c) => c === activeColour), true, "one still colour for the in-progress cells");
	assert.ok(!colours.slice(0, 10).includes(activeColour) && colours[15] !== activeColour);
	// The fill's last colour, half faded: same hue, between it and the track, never paler than the fill.
	const oklch = (c: string) => colorToOklch(rgbColor(...(c.split(";").map(Number) as [number, number, number])));
	const [last, now, left] = [oklch(colours[9]!), oklch(activeColour), oklch(colours[15]!)];
	assert.ok(Math.abs(last.h - now.h) < 8, `same hue as the fill's end (${last.h} vs ${now.h})`);
	assert.ok(now.l < last.l && now.l > left.l, "between the fill and the track");
});
