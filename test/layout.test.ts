import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutRow, type Measure, type Segment } from "../src/core/layout.ts";

const measure: Measure = {
	width: (s) => s.length,
	truncate: (s, w) => (s.length <= w ? s : `${s.slice(0, Math.max(0, w - 1))}…`),
};
const plain = (text: string, priority: number): Segment => ({ text, priority, paint: (t) => t });
const opts = (width: number) => ({ width, separator: " · ", paintSeparator: (t: string) => t, measure });

test("fills the row exactly", () => {
	const row = layoutRow([plain("left", 0)], [plain("right", 0)], opts(20));
	assert.equal(row, `left${" ".repeat(11)}right`);
	assert.equal(row.length, 20);
});

test("joins segments with the separator", () => {
	const row = layoutRow([plain("a", 0), plain("b", 1)], [], opts(10));
	assert.equal(row, "a · b     ");
});

test("drops the least important segment first", () => {
	const row = layoutRow([plain("cwd", 3), plain("session", 6)], [plain("model", 1)], opts(14));
	assert.equal(row, "cwd      model");
});

test("truncates the last remaining segment", () => {
	const row = layoutRow([plain("a-very-long-segment", 0)], [], opts(8));
	assert.equal(row, "a-very-…");
});

test("ignores empty segments and returns nothing for zero width", () => {
	assert.equal(layoutRow([plain("", 0)], [plain("x", 0)], opts(3)), "  x");
	assert.equal(layoutRow([plain("x", 0)], [], opts(0)), "");
});
