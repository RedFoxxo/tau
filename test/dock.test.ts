import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { defaultConfig } from "../src/core/config.ts";
import type { BgTask } from "../src/integrations/bgtasks.ts";
import type { Todo } from "../src/integrations/todos.ts";
import { dockItems, dockTasks, FINISHED_VISIBLE_MS, TauDock, TODOS_DONE_VISIBLE_MS } from "../src/ui/dock.ts";
import { fakeTheme } from "./fixtures.ts";

const dock = (statuses: Map<string, string> | undefined, config = defaultConfig(), tasks?: BgTask[], now = 1_000_000, todos?: Todo[]) =>
	new TauDock(fakeTheme(), { config: () => config, statuses: () => statuses, tasks: () => tasks, todos: () => todos, now: () => now });
const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

test("an empty dock takes no space, so the box sits right under the chat", () => {
	assert.deepEqual(dock(undefined).render(80), []);
	assert.deepEqual(dock(new Map()).render(80), []);
	assert.deepEqual(dock(new Map([["x", "  \n "]])).render(80), []);
});

test("one item per line, with a blank line above and below", () => {
	const lines = dock(new Map([["bg", "⏵ bg 3 stopped"], ["sub", "subagent\nrunning"]])).render(80);
	assert.deepEqual(lines, ["", `${" ".repeat(11)}⏵ bg 3 stopped`, `${" ".repeat(11)}subagent running`, ""]);
});

test("long items are cut to the width", () => {
	for (const line of dock(new Map([["x", "y".repeat(200)]])).render(40)) assert.ok(visibleWidth(line) <= 40);
});

test("timestamp-pi's cache countdown is hidden while Tau shows its own", () => {
	const statuses = new Map([["cache-timestamp-pi", "⏳ cache 4:00"], ["bg", "⏵ 2 tasks"]]);
	assert.deepEqual(dockItems(statuses, new Set(["cache-timestamp-pi"])), ["⏵ 2 tasks"]);
	assert.deepEqual(dockItems(statuses, new Set()), ["⏳ cache 4:00", "⏵ 2 tasks"]);
});

test("statuses can be switched off in /tau", () => {
	const config = defaultConfig();
	config.footer.statuses = false;
	assert.deepEqual(dock(new Map([["bg", "⏵ 2 tasks"]]), config).render(80), []);
});

const task = (over: Partial<BgTask>): BgTask => ({ id: "t", command: "npm test", status: "running", startTime: 1_000_000 - 41_000, isAgent: false, seen: false, ...over });

test("tasks line: running ones with elapsed time, then recent finished ones", () => {
	const tasks = [
		task({ id: "a", name: "npm test" }),
		task({ id: "b", name: "build", status: "completed", startTime: 900_000, endTime: 912_000 }),
		task({ id: "c", name: "lint", status: "failed", exitCode: 1, startTime: 990_000, endTime: 993_000 }),
	];
	const lines = dock(new Map(), defaultConfig(), tasks).render(160).map(plain);
	assert.equal(lines.length, 3);
	assert.match(lines[1]!, /^ {2}tasks {4}\S npm test 0:41 {5}\S {2}lint exit 1 · 3s {5}\S build 12s$/);
});

test("finished tasks leave the dock after a while; seen ones right away", () => {
	const old = task({ id: "o", status: "completed", endTime: 1_000_000 - FINISHED_VISIBLE_MS - 1 });
	const seen = task({ id: "s", status: "completed", endTime: 999_000, seen: true });
	assert.deepEqual(dockTasks([old, seen], 1_000_000), []);
	assert.deepEqual(dock(new Map(), defaultConfig(), [old, seen]).render(80), []);
});

test("the package's own status text is hidden while Tau shows its tasks", () => {
	const statuses = new Map([["background-tasks", "bg 1 running"]]);
	const lines = dock(statuses, defaultConfig(), [task({})]).render(120).map(plain);
	assert.doesNotMatch(lines.join("\n"), /bg 1 running/);
	assert.match(dock(statuses, defaultConfig(), undefined).render(120).map(plain).join("\n"), /bg 1 running/);
});

test("todos: a progress line, what is in progress, the next ones, the rest counted", () => {
	const todos: Todo[] = [
		{ id: 1, subject: "Scaffold", status: "completed" },
		{ id: 2, subject: "Agents in the dock", status: "in_progress" },
		{ id: 3, subject: "Todos in the dock", status: "pending" },
		{ id: 4, subject: "Cache icons", status: "pending" },
		{ id: 5, subject: "Bar", status: "pending" },
		{ id: 6, subject: "Shimmer", status: "pending" },
	];
	const lines = dock(new Map(), defaultConfig(), undefined, 1_000_000, todos).render(100).map(plain);
	assert.match(lines[1]!, /^ {2}todos {4}[𜴳🯦]+ 1\/6$/u);
	assert.match(lines[2]!, /^ {11}● Agents in the dock$/);
	assert.match(lines[3]!, /^ {11}○ Todos in the dock$/);
	assert.match(lines[6]!, /^ {11}\+1 more$/);
	assert.equal(lines.at(-1), "");
});

test("todos and tasks are separate blocks with a blank line between them", () => {
	const todos: Todo[] = [{ id: 1, subject: "One", status: "pending" }];
	const lines = dock(new Map(), defaultConfig(), [task({})], 1_000_000, todos).render(120).map(plain);
	const tasksAt = lines.findIndex((l) => /tasks/.test(l));
	assert.equal(lines[tasksAt - 1], "");
});

test("a finished list collapses to one line", () => {
	const lines = dock(new Map(), defaultConfig(), undefined, 1_000_000, [{ id: 1, subject: "x", status: "completed" }]).render(100).map(plain);
	assert.equal(lines.length, 3);
	assert.match(lines[1]!, /1\/1 \S all done$/);
});

test("a finished list stays for a minute, then leaves the dock", () => {
	let now = 1_000_000;
	let todos: Todo[] = [{ id: 1, subject: "x", status: "completed" }];
	const d = new TauDock(fakeTheme(), { config: () => defaultConfig(), statuses: () => new Map(), tasks: () => undefined, todos: () => todos, now: () => now });
	assert.match(d.render(100).map(plain).join("\n"), /all done/);
	now += TODOS_DONE_VISIBLE_MS - 1;
	assert.match(d.render(100).map(plain).join("\n"), /all done/, "still there just before the minute is up");
	now += 1;
	assert.deepEqual(d.render(100), [], "gone after a minute");
	// A new list (or a reopened todo) shows again, and a fresh minute starts when it is done.
	todos = [...todos, { id: 2, subject: "y", status: "pending" }];
	assert.match(d.render(100).map(plain).join("\n"), /1\/2/);
	todos = [todos[0]!, { id: 2, subject: "y", status: "completed" }];
	now += 10 * 60_000;
	assert.match(d.render(100).map(plain).join("\n"), /2\/2 \S all done/);
});

test("the minute counts from when the list was finished, not from when the dock first saw it", () => {
	const todos: Todo[] = [{ id: 1, subject: "x", status: "completed" }];
	const at = (doneAt: number | undefined, now: number) =>
		new TauDock(fakeTheme(), { config: () => defaultConfig(), statuses: () => new Map(), tasks: () => undefined, todos: () => todos, todosDoneAt: () => doneAt, now: () => now }).render(100);
	assert.match(at(1_000_000 - 30_000, 1_000_000).map(plain).join("\n"), /all done/, "finished 30 s ago: still there");
	assert.deepEqual(at(1_000_000 - TODOS_DONE_VISIBLE_MS, 1_000_000), [], "finished a minute ago: gone");
	assert.deepEqual(at(0, 1_000_000), [], "finished in an earlier session (restored on resume): never shown");
});

test("an unfinished list never times out", () => {
	const todos: Todo[] = [{ id: 1, subject: "x", status: "pending" }];
	assert.match(dock(new Map(), defaultConfig(), undefined, 1_000_000, todos).render(100).map(plain).join("\n"), /0\/1/);
});
