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
	assert.equal(block.length, 2, "label line and one code line");
	assert.match(plain(block[0]!), /^ ts\s*$/);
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
	assert.equal(block.length, 3, "label + two wrapped lines");
	for (const line of block) assert.equal(visibleWidth(line), 40);
});

test("an unfinished fence (still streaming) is left for pi", () => {
	const src = "```ts\nconst x = 1;";
	assert.equal(styleMarkdown(src, 40, style), src);
});

test("headings get an accent bar; '#' lines inside code are not headings", () => {
	const out = styleMarkdown("## Findings\n\nText\n\n```py\n# comment\n```", 40, style);
	assert.match(plain(out), /^▍ Findings$/m, "a space between the bar and the title");
	assert.doesNotMatch(out, /^## /m);
	assert.doesNotMatch(plain(out), /▍ ?comment/);
});

test("Note / Warning / Tip quotes become callouts with a coloured bar", () => {
	const out = plain(styleMarkdown("> **Note:** kitty draws Nerd Font icons\n> wider than other characters.", 40, style));
	assert.match(out, /^┃ i  Note\n┃\n┃ kitty draws Nerd Font icons/m, "icon spaced from the title, an empty bar line under it");
	assert.doesNotMatch(out, /^>/m);
	assert.match(plain(styleMarkdown("> [!WARNING]\n> Careful.", 40, style)), /^┃ !  Warning\n┃\n┃ Careful\.$/m);
	const quote = "> just a quote";
	assert.equal(styleMarkdown(quote, 40, style), quote, "other quotes stay quotes");
});

test("short inline code becomes a chip; code with Markdown characters is left alone", () => {
	const out = styleMarkdown("Run `npm test` and `a*b`.", 60, style);
	assert.match(out, /\x1b\[48;5;236m\u00a0npm\u00a0test\u00a0/, "non-breaking spaces: pi can't wrap inside a chip");
	assert.match(out, /`a\*b`/);
});

test("the user's message gets a 'you · time' header", () => {
	assert.match(plain(userHeader("hi!", "13:31", style)), /^u {2}you · 13:31\nhi!$/);
	assert.match(plain(userHeader("---\nx", "13:31", style)), /13:31\n\n---/, "a rule line can't turn the header into a heading");
});
