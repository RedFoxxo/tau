// Model-controlled text (tool arguments, todo subjects, task names, memory items) must never
// reach the terminal with its own escape sequences or line breaks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { defaultConfig } from "../src/core/config.ts";
import type { BgTask } from "../src/integrations/bgtasks.ts";
import type { Todo } from "../src/integrations/todos.ts";
import { getKit } from "../src/ui/design.ts";
import { shortName, TauDock } from "../src/ui/dock.ts";
import { memoryLines } from "../src/ui/memory.ts";
import { toolRow, toolSummary } from "../src/ui/tools.ts";
import { fakeTheme } from "./fixtures.ts";

const EVIL = "\x1b]52;c;ZXZpbA==\x07\x1b[2J\x1b]0;pwned\x1b\\a\nb\rc";
/** Every ESC in the output must be one Tau drew itself: a colour (SGR) sequence. */
const onlyTauEscapes = (text: string) => !/\x1b(?!\[[0-9;]*m)/.test(text) && !/[\x00-\x08\x0b-\x1a\x1c-\x1f\x7f-\x9f]/.test(text);

test("tool summaries drop control codes and line breaks", () => {
	for (const tool of ["bash", "read", "edit", "grep", "mcp_search"]) {
		const args = { command: EVIL, path: EVIL, pattern: EVIL, query: EVIL };
		const summary = toolSummary(tool, args, "/work", "/home/me");
		assert.ok(onlyTauEscapes(summary) && !summary.includes("\x1b") && !/[\r\n]/.test(summary), `${tool}: ${JSON.stringify(summary)}`);
	}
});

test("a tool row built from hostile text has only Tau's own escapes and one line", () => {
	const kit = getKit(fakeTheme(), "nova", "nerd");
	const row = toolRow(kit, EVIL, EVIL, "", 80);
	assert.ok(onlyTauEscapes(row) && !row.includes("\n"));
	assert.ok(visibleWidth(row) <= 80);
});

test("todo subjects and task names in the dock are sanitised", () => {
	const todos: Todo[] = [
		{ id: 1, subject: EVIL, status: "in_progress" },
		{ id: 2, subject: EVIL, status: "pending" },
	] as never;
	const task = { id: "t", name: EVIL, command: "x", status: "running", startTime: 0 } as BgTask;
	for (const size of ["compact", "normal", "full"] as const) {
		const config = { ...defaultConfig(), dockSize: size };
		const lines = new TauDock(fakeTheme(), { config: () => config, statuses: () => undefined, tasks: () => [task], todos: () => todos, now: () => 1_000 }).render(80);
		for (const line of lines) assert.ok(onlyTauEscapes(line) && !line.includes("\n"), `${size}: ${JSON.stringify(line)}`);
	}
});

test("shortName cuts by code points, not UTF-16 halves", () => {
	const name = shortName({ id: "t", command: "😀".repeat(40), status: "running", startTime: 0 } as BgTask);
	assert.equal([...name].length, 28);
	assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(name));
});

test("memory items are sanitised", () => {
	const kit = getKit(fakeTheme(), "nova", "nerd");
	const lines = memoryLines(kit, { headline: EVIL, items: [{ text: EVIL, important: true }] } as never, true, 80);
	for (const line of lines) assert.ok(onlyTauEscapes(line), JSON.stringify(line));
});
