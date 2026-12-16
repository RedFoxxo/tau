import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { styleMarkdown, userHeader, type MarkdownStyle } from "../src/ui/markdown.ts";

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const tag = (name: string) => (s: string) => `\x1b[3${name.length % 8}m${s}\x1b[39m`;
const style: MarkdownStyle = {
	accent: tag("accent"),
	secondary: tag("sec"),
	warning: tag("warn"),
	info: tag("info"),
	dim: tag("di"),
	bold: (s) => `\x1b[1m${s}\x1b[22m`,
	codeBg: "\x1b[48;5;236m",
	highlight: (code) => code.split("\n"),
	icons: { note: "i", warning: "!", tip: "*", user: "u" },
	gap: () => "  ",
};

test("a fenced code block becomes a solid block with a language label, at the full width", () => {
	const out = styleMarkdown("Before\n\n```ts\nconst x = a * b;\n```\n\nAfter", 40, style);
	assert.doesNotMatch(out, /```/, "no fence left for pi to draw");
	const block = out.split("\n").filter((l) => l.includes("\x1b[48;5;236m"));
	assert.equal(block.length, 3, "top row with the label, one code line, empty bottom row");
	assert.match(plain(block[0]!), /^\s+ts $/, "the label sits at the right edge of the top row");
	assert.match(plain(block[2]!), /^\s+$/, "an empty row at the bottom, like the user's block");
	for (const line of block) {
		assert.ok(line.startsWith("\x1b["), "starts with an escape, so Markdown can't read it as a heading or list");
		assert.equal(visibleWidth(line.replace(/\\(?=[^\w\s])/g, "")), 40, "full width once escapes are removed");
	}
	assert.match(block[1]!, /a \\\* b/, "Markdown characters inside code are escaped");
	const links = styleMarkdown("```\narr[i](j) f(x)\n```", 40, style);
	assert.match(links, /arr\[i\\\]\(j\) f\(x\)/, "only ] is escaped: pi reads \\( and \\[ as maths");
	assert.match(out, /^Before$/m);
	assert.match(out, /^After$/m);
});

test("long code lines wrap inside the block instead of breaking it", () => {
	const out = styleMarkdown(`\`\`\`\n${"x".repeat(70)}\n\`\`\``, 40, style);
	const block = out.split("\n").filter((l) => l.includes("\x1b[48;5;236m"));
	assert.equal(block.length, 4, "label row + two wrapped lines + bottom row");
	for (const line of block) assert.equal(visibleWidth(line), 40);
});

test("an unfinished fence (still streaming) is left for pi", () => {
	const src = "```ts\nconst x = 1;";
	assert.equal(styleMarkdown(src, 40, style), src);
});

test("headings get an accent bar; '#' lines inside code are not headings", () => {
	const out = styleMarkdown("## Findings\n\nText\n\n```py\n# comment\n```", 40, style);
	assert.match(plain(out), /^▍ Findings\n\nText$/m, "a space after the bar, an empty line under the heading");
	assert.match(plain(styleMarkdown("# Title\n\nText", 40, style)), /^▍ Title\n\nText$/m, "no second empty line");
	assert.doesNotMatch(out, /^## /m);
	assert.doesNotMatch(plain(out), /▍ ?comment/);
});

test("Note / Warning / Tip quotes become callouts with a coloured bar", () => {
	const out = plain(styleMarkdown("> **Note:** kitty draws Nerd Font icons\n> wider than other characters.", 40, style));
	assert.match(out, /^┃ i  Note\n┃ kitty draws Nerd Font icons/m, "icon spaced from the title, the text right under it");
	assert.doesNotMatch(out, /^>/m);
	assert.match(plain(styleMarkdown("> [!WARNING]\n> Careful.", 40, style)), /^┃ !  Warning\n┃ Careful\.$/m);
	const quote = "> just a quote";
	assert.equal(styleMarkdown(quote, 40, style), quote, "other quotes stay quotes");
});

test("short inline code becomes a chip; code with Markdown characters is left alone", () => {
	const out = styleMarkdown("Run `npm test` and `a*b`.", 60, style);
	assert.match(out, /\x1b\[48;5;236m\u00a0npm\u00a0test\u00a0/, "non-breaking spaces: pi can't wrap inside a chip");
	assert.match(out, /`a\*b`/);
});

test("a short first line carries 'you · time' at its right edge; otherwise the header gets its own line", () => {
	const short = userHeader("hi!", "13:31", style, 40);
	assert.equal(short.split("\n").length, 1, "no extra line");
	assert.match(plain(short).replaceAll("\u00a0", " "), /^hi! +u {2}you · 13:31$/);
	assert.equal(visibleWidth(short), 40);
	assert.match(plain(userHeader("x".repeat(39), "13:31", style, 40)), /^u {2}you · 13:31\n\nx{39}$/, "too long: header line, an empty line under it like Claude's");
	assert.match(plain(userHeader("- item", "13:31", style, 40)), /^u {2}you · 13:31\n\n- item$/, "a list keeps its first line clean");
	assert.match(plain(userHeader("hi!\nmore", "13:31", style, 40)), /you · 13:31\nmore$/, "only the first line changes");
	assert.match(plain(userHeader("---\nx", "13:31", style, 40)), /13:31\n\n---/, "a rule line can't turn the header into a heading");
});

test("a code block always has an empty line above and below, even when the text runs straight into it", () => {
	const lines = plain(styleMarkdown("Committed, not pushed:\n```\n130a9dd fix\n```\nThe first commit", 40, style)).split("\n");
	const label = lines.findIndex((l) => /^\s+code $/.test(l));
	assert.equal(lines[label - 1], "", "empty line above");
	assert.equal(lines[label - 2], "Committed, not pushed:");
	assert.equal(lines[label + 3], "", "empty line below");
	assert.equal(lines[label + 4], "The first commit");
	const spaced = plain(styleMarkdown("Text\n\n```\nx\n```\n\nAfter", 40, style)).split("\n");
	assert.ok(!spaced.some((l, i) => l === "" && spaced[i + 1] === ""), "no doubled empty lines when they are already there");
});
