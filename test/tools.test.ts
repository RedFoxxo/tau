import assert from "node:assert/strict";
import { test } from "node:test";
import { colorToOklch, rgbColor, visibleWidth } from "@earendil-works/pi-tui";
import { getKit } from "../src/ui/design.ts";
import { compactToolRenderer, OutputFrame, resultLineCount, rowStatus, TOOL_PULSE_MS, ToolGroups, toolIcon, toolRow, ToolRowComponent, toolStatus, toolSummary } from "../src/ui/tools.ts";
import { fakeTheme } from "./fixtures.ts";

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const kit = getKit(fakeTheme(), "nova", "nerd");

test("a short summary of what each tool does", () => {
	assert.equal(toolSummary("bash", { command: "rg -n tau src\nsecond line" }, "/home/me", "/home/me"), "rg -n tau src");
	assert.equal(toolSummary("read", { path: "/home/me/tau/src/ui/footer.ts", offset: 158, limit: 43 }, "/home/me", "/home/me"), "~/tau/src/ui/footer.ts:158-200");
	assert.equal(toolSummary("edit", { path: "/home/me/x.ts", edits: [{}, {}] }, "/home/me", "/home/me"), "~/x.ts · 2 edits");
	assert.equal(toolSummary("write", { path: "/home/me/repo/a.md", content: "x" }, "/home/me/repo", "/home/me"), "a.md");
	assert.equal(toolSummary("mcp__x__search", { query: "angular signals", limit: 5 }, "/", "/home/me"), "angular signals");
	assert.equal(toolSummary("weird", {}, "/", "/home/me"), "");
});

test("status: running, done with time and size, failed", () => {
	assert.equal(plain(toolStatus(kit, { isPartial: true, isError: false })), "running");
	assert.equal(plain(toolStatus(kit, { isPartial: false, isError: false, durationMs: 340, lines: 12 })), `${kit.icons.done} 340ms · 12 lines`);
	assert.equal(plain(toolStatus(kit, { isPartial: false, isError: false, durationMs: 3.4 })), `${kit.icons.done} 3ms`);
	assert.equal(plain(toolStatus(kit, { isPartial: false, isError: false, durationMs: 0.2 })), `${kit.icons.done} <1ms`);
	assert.equal(plain(toolStatus(kit, { isPartial: false, isError: true, durationMs: 1200 })), `${kit.icons.failed} 1.2s`);
	assert.equal(plain(toolStatus(kit, { isPartial: false, isError: false, lines: 1 })), `${kit.icons.done} 1 line`);
});

test("the row puts the status on the right edge and cuts the summary to fit", () => {
	const row = toolRow(kit, "bash", "x".repeat(200), "✓ 0.3s", 60);
	assert.equal(visibleWidth(row), 59, "one cell free on the right, like the text margin (pi's scrollbar sits there)");
	assert.ok(plain(row).endsWith("✓ 0.3s"));
	assert.match(plain(row), /bash +x+…/);
	const short = plain(toolRow(kit, "read", "a.ts", "✓ 3 lines", 40));
	assert.match(short, /^.+read +a\.ts +✓ 3 lines$/);
	assert.equal(visibleWidth(short), 39);
});

test("a running tool's icon breathes in its own colour, slowly; a finished one stays still", () => {
	const at = (ms: number | undefined) => toolRow(kit, "bash", "npm test", "running", 60, false, ms);
	const still = toolRow(kit, "bash", "npm test", "running", 60);
	assert.equal(TOOL_PULSE_MS, 3_000, "one 3 s breath, like the footer's waiting dot");
	assert.equal(plain(at(0)), plain(at(TOOL_PULSE_MS / 2)), "only the colour changes, never the text or its width");
	assert.equal(at(0), still, "a breath starts at the icon's resting colour: no jump when it begins");
	assert.notEqual(at(TOOL_PULSE_MS / 2), still, "dimmer halfway through");
	assert.equal(at(0), at(TOOL_PULSE_MS), "one breath per TOOL_PULSE_MS");
	const fg = (row: string) => row.match(/\x1b\[38;2;(\d+);(\d+);(\d+)m/)!.slice(1).map(Number);
	const [r, g, b] = fg(still);
	const [r2, g2, b2] = fg(at(TOOL_PULSE_MS / 2));
	assert.ok(r2! < r! && g2! < g! && b2! < b!, "darker at the bottom of a breath");
	const hue = (rgb: number[]) => colorToOklch(rgbColor(rgb[0]!, rgb[1]!, rgb[2]!)).h;
	assert.ok(Math.abs(hue([r!, g!, b!]) - hue([r2!, g2!, b2!])) < 8, "the same hue: no other colour");
});

test("a tool row breathes from the moment it appears, from its own start", () => {
	let clock = 50_000;
	const renderer = compactToolRenderer(() => kit, "/home/me", () => true, new ToolGroups(), () => true, () => clock)("bash", () => undefined)!;
	const context = { args: { command: "npm test" }, toolCallId: "t1", state: {}, cwd: "/home/me", executionStarted: false, argsComplete: false, isPartial: true, expanded: false, isError: false, durationMs: undefined };
	const row = () => (renderer.renderCall!(context.args as never, fakeTheme() as never, context as never) as ToolRowComponent).render(60).at(-1)!;
	const still = toolRow(kit, "bash", "npm test", toolStatus(kit, { isPartial: true, isError: false }), 60);
	const first = row();
	assert.equal(first, still, "starts at the resting colour, whatever the clock says");
	clock += TOOL_PULSE_MS / 2;
	assert.notEqual(row(), still, "breathing while the command is still being written, before pi runs it");
});

test("lines of text in a tool result", () => {
	assert.equal(resultLineCount({ content: [{ type: "text", text: "a\nb\nc\n" }] }), 3);
	assert.equal(resultLineCount({ content: [{ type: "image" }] }), undefined);
	assert.equal(resultLineCount(undefined), undefined);
});

test("grouped rows: the first collapsed row draws the run, the others draw nothing", () => {
	const groups = new ToolGroups();
	groups.addMessage([{ type: "text" }, { type: "toolCall", id: "a" }, { type: "toolCall", id: "b" }, { type: "toolCall", id: "c" }]);
	const expanded = new Set<string>();
	for (const id of ["a", "b", "c"]) groups.register(id, { line: () => `row ${id}`, expanded: () => expanded.has(id) });
	assert.deepEqual(groups.linesFor("a", 80), ["row a", "row b", "row c"]);
	assert.deepEqual(groups.linesFor("b", 80), []);
	assert.deepEqual(groups.linesFor("c", 80), []);
	expanded.add("b");
	assert.deepEqual(groups.linesFor("a", 80), ["row a"], "an expanded row breaks the run");
	assert.deepEqual(groups.linesFor("b", 80), ["row b"], "and draws itself, above its output");
	assert.deepEqual(groups.linesFor("c", 80), ["row c"], "the next run starts after it");
});

test("rows outside any known message draw themselves", () => {
	const groups = new ToolGroups();
	groups.register("x", { line: () => "row x", expanded: () => false });
	assert.deepEqual(groups.linesFor("x", 80), ["row x"]);
	assert.deepEqual(groups.linesFor("unknown", 80), []);
});

test("rows right after each other group across messages, until something visible comes between", () => {
	const groups = new ToolGroups();
	groups.addMessage([{ type: "toolCall", id: "a" }]);
	groups.addMessage([{ type: "toolCall", id: "b" }]); // next message, nothing drawn in between
	groups.addMessage([{ type: "thinking", thinking: "hmm" }, { type: "toolCall", id: "c" }]);
	groups.addMessage([{ type: "toolCall", id: "d" }]);
	groups.breakRun(); // the user's message
	groups.addMessage([{ type: "toolCall", id: "e" }]);
	for (const id of ["a", "b", "c", "d", "e"]) groups.register(id, { line: () => `row ${id}`, expanded: () => false });
	assert.deepEqual(groups.linesFor("a", 80), ["row a", "row b"]);
	assert.deepEqual(groups.linesFor("c", 80), ["row c", "row d"]);
	assert.deepEqual(groups.linesFor("e", 80), ["row e"]);
});

test("only side-by-side tool calls form a group", () => {
	const groups = new ToolGroups();
	groups.addMessage([{ type: "toolCall", id: "a" }, { type: "text" }, { type: "toolCall", id: "b" }]);
	for (const id of ["a", "b"]) groups.register(id, { line: () => `row ${id}`, expanded: () => false });
	assert.deepEqual(groups.linesFor("a", 80), ["row a"]);
	assert.deepEqual(groups.linesFor("b", 80), ["row b"]);
});

test("while a message streams, tool calls join their group at once; unfinished text waits", () => {
	const groups = new ToolGroups();
	groups.addMessage([{ type: "toolCall", id: "a" }], { key: "m1" });
	groups.addMessage([{ type: "toolCall", id: "a" }, { type: "toolCall", id: "b" }], { key: "m1" }); // b streams in
	groups.addMessage([{ type: "toolCall", id: "a" }, { type: "toolCall", id: "b" }], { key: "m1", final: true });
	groups.addMessage([{ type: "text", text: "" }], { key: "m2" }); // text just started: nothing drawn yet
	groups.addMessage([{ type: "text", text: "" }, { type: "toolCall", id: "c" }], { key: "m2" }); // it stayed empty
	for (const id of ["a", "b", "c"]) groups.register(id, { line: () => `row ${id}`, expanded: () => false });
	assert.deepEqual(groups.linesFor("a", 80), ["row a", "row b", "row c"], "repeated updates don't duplicate or split");
});

test("expanded output hangs under its row: indented, with a bar, no empty edges", () => {
	const inner = { render: (w: number) => ["", `out ${w}`, "x".repeat(200), ""], invalidate() {} };
	const lines = new OutputFrame(() => kit, inner, ["$ rg -n tau src"]).render(60).map(plain);
	assert.match(lines[0]!, /^ │ {3}\$ rg -n tau src$/, "the bar sits under the tool icon (column 1); the text stays in column 5");
	assert.match(lines[1]!, /^ │ {3}out 55$/, "the inner output gets the width left after the frame");
	assert.ok(lines.every((l) => l.startsWith(" │   ")));
	assert.ok(!lines.some((l) => l.trimEnd() === " │"), "no empty first or last line");
});

test("each tool gets its own icon instead of an arrow; unknown tools a generic one", () => {
	assert.equal(toolIcon("nerd", "bash"), "\uf489");
	assert.equal(toolIcon("nerd", "read"), "\uf4a5");
	assert.equal(toolIcon("nerd", "edit"), "\uf448");
	assert.equal(toolIcon("nerd", "subagent"), "\uf4be");
	assert.equal(toolIcon("nerd", "bg_run"), "\uf46a");
	assert.equal(toolIcon("nerd", "web_search"), "\uf484");
	assert.equal(toolIcon("nerd", "mcp__x__y"), "\uf425");
	assert.equal(toolIcon("ascii", "bash"), ">");
	const row = plain(toolRow(kit, "bash", "ls", "✓", 40));
	assert.match(row, /^ \uf489 {2}bash/u);
	assert.doesNotMatch(row, /[▸▾]/);
});

test("a click opens exactly the row it lands on, and its output appears right under it", () => {
	const groups = new ToolGroups();
	groups.addMessage([{ type: "toolCall", id: "a" }, { type: "toolCall", id: "b" }, { type: "toolCall", id: "c" }]);
	for (const id of ["a", "b", "c"]) {
		groups.register(id, { line: (_w, open) => `row ${id}${open ? " open" : ""}`, expanded: () => false, output: () => [`out ${id} 1`, `out ${id} 2`] });
	}
	assert.deepEqual(groups.layoutFor("a", 80).owners, ["a", "b", "c"]);
	assert.equal(groups.toggle("b"), true);
	const { lines, owners } = groups.layoutFor("a", 80);
	assert.deepEqual(lines, ["row a", "row b open", "out b 1", "out b 2", "row c"], "the group stays together; b's output under b");
	assert.deepEqual(owners, ["a", "b", "b", "b", "c"], "a click on b's output belongs to b");
	assert.deepEqual(groups.linesFor("b", 80), [], "still drawn by the first row");
	groups.toggle("b");
	assert.deepEqual(groups.linesFor("a", 80), ["row a", "row b", "row c"], "a second click closes it");
	groups.register("d", { line: () => "row d", expanded: () => false });
	assert.equal(groups.toggle("d"), false, "nothing to open before there is a result");
});


test("a restored row with a result is done, not running (it never started in this run)", () => {
	assert.deepEqual(rowStatus({ executionStarted: false, isPartial: false, isError: false, durationMs: 300 }, { lines: 2, hasResult: true }), {
		isPartial: false,
		isError: false,
		durationMs: 300,
		lines: 2,
	});
	assert.equal(rowStatus({ executionStarted: true, isPartial: true, isError: false, durationMs: undefined }, { hasResult: false }).isPartial, true, "streaming: running");
	assert.equal(rowStatus({ executionStarted: false, isPartial: false, isError: false, durationMs: undefined }, { hasResult: false }).isPartial, true, "no result yet: running");
});

test("a tool row stays quiet: the command is muted and the tool name dim, never the bright text colour", () => {
	const row = toolRow(kit, "bash", "rg -n tau src", "✓", 60);
	assert.ok(row.includes(kit.paint.muted("rg -n tau src")), "summary in the muted grey");
	assert.ok(row.includes(kit.paint.dim("bash  ")), "tool name in the dim grey");
	assert.ok(!row.includes(kit.paint.text("rg -n tau src")), "not the answer's text colour");
});

test("opening a row with a click tells the host, so it can keep the row in place; closing does not", () => {
	const groups = new ToolGroups();
	let opened = 0;
	groups.onOpen = () => opened++;
	groups.register("a", { line: () => "row a", expanded: () => false, output: () => ["out"] });
	const row = new ToolRowComponent(groups, "a");
	row.render(80);
	assert.deepEqual(row.handleMouse({ type: "click", button: "left", y: 0 }), { handled: true });
	assert.equal(opened, 1);
	row.render(80);
	row.handleMouse({ type: "click", button: "left", y: 0 });
	assert.equal(opened, 1, "closing keeps the scroll as it is");
});
