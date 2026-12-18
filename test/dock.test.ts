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

test("one item per line, a blank line below; none above (pi already leaves one)", () => {
	const lines = dock(new Map([["bg", "⏵ bg 3 stopped"], ["sub", "subagent\nrunning"]])).render(80);
	assert.deepEqual(lines, [`${" ".repeat(11)}⏵ bg 3 stopped`, `${" ".repeat(11)}subagent running`, ""]);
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

test("running line: jobs with elapsed time, services with their port, then recent job results", () => {
	const tasks = [
		task({ id: "a", name: "npm test" }),
		task({ id: "s", name: "RDA server", command: "dotnet run --project RDA.Server --urls http://localhost:5099" }),
		task({ id: "b", name: "build", status: "completed", startTime: 950_000, endTime: 962_000 }),
		task({ id: "c", name: "lint", status: "failed", exitCode: 1, startTime: 990_000, endTime: 993_000 }),
	];
	const lines = dock(new Map(), defaultConfig(), tasks).render(160).map(plain);
	assert.equal(lines.length, 2);
	assert.match(lines[0]!, /^ {2}running {2}\S+ npm test 0:41 {5}\S+ RDA server :5099 {5}\S+ {1,2}lint exit 1 · 3s {5}\S+ build 12s$/u);
});

test("stopped on purpose: gone right away, jobs and services alike", () => {
	const killedJob = task({ id: "k", name: "tests", status: "killed", endTime: 999_000 });
	const killedService = task({ id: "ks", name: "RDA server on 5099", command: "dotnet run --urls http://localhost:5099", status: "killed", endTime: 999_000 });
	assert.deepEqual(dockTasks([killedJob, killedService], 1_000_000), []);
});

test("a service shows after it ends only when it crashed", () => {
	const crashed = task({ id: "x", name: "api", command: "npm run dev", status: "failed", exitCode: 1, endTime: 999_000 });
	const exited = task({ id: "y", name: "web", command: "ng serve --port 4200", status: "completed", exitCode: 0, endTime: 999_000 });
	assert.deepEqual(dockTasks([crashed, exited], 1_000_000).map((t) => t.id), ["x"]);
	assert.match(dock(new Map(), defaultConfig(), [crashed]).render(120).map(plain).join("\n"), /api crashed · exit 1/);
});

test("a port already in the name is not repeated", () => {
	const s = task({ id: "p", name: "RDA server prod 5099", command: "dotnet run --urls http://localhost:5099" });
	assert.match(dock(new Map(), defaultConfig(), [s]).render(120).map(plain).join("\n"), /RDA server prod 5099(?! :5099)/);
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
	assert.match(lines[0]!, /^ {2}todos {4}[𜴳🯦]+ 1\/6 · 1 active$/u, "how many are in progress, beside the count");
	assert.match(lines[1]!, /^ {11}● Agents in the dock$/);
	assert.match(lines[2]!, /^ {11}○ Todos in the dock$/);
	assert.match(lines[5]!, /^ {11}\+1 more · 1 done +alt\+v all$/, "what is hidden, and how to see it all");
	assert.equal(lines.at(-1), "");
});

test("todos: only finished ones hidden still say how many and how to see them", () => {
	const todos: Todo[] = [
		{ id: 1, subject: "Scaffold", status: "completed" },
		{ id: 2, subject: "Bar", status: "in_progress" },
	];
	const lines = dock(new Map(), defaultConfig(), undefined, 1_000_000, todos).render(100).map(plain);
	assert.match(lines[2]!, /^ {11}1 done +alt\+v all$/);
	const open: Todo[] = [{ id: 1, subject: "Bar", status: "in_progress" }];
	assert.ok(!dock(new Map(), defaultConfig(), undefined, 1_000_000, open).render(100).map(plain).some((l) => /alt\+v/.test(l)), "nothing hidden, no hint");
});

test("todos: an open list with nothing in progress says so, or that it waits on agents", () => {
	const todos: Todo[] = [
		{ id: 1, subject: "Scaffold", status: "completed" },
		{ id: 2, subject: "Check the workers", status: "pending" },
	];
	const idle = dock(new Map(), defaultConfig(), undefined, 1_000_000, todos).render(100).map(plain);
	assert.match(idle[0]!, /1\/2 · nothing in progress$/);
	const waiting = sized("normal", sixAgents, todos);
	assert.match(waiting[0]!, /1\/2 · waiting on 6 agents$/);
	const compact = sized("compact", [], todos).filter((l) => l.trim() !== "");
	assert.match(compact[0]!, /1\/2 · nothing in progress · ○ Check the workers$/u, "the next one keeps its pending mark");
	const busy = dock(new Map(), defaultConfig(), undefined, 1_000_000, [{ id: 1, subject: "x", status: "in_progress" }]).render(100).map(plain);
	assert.ok(!/nothing in progress/.test(busy[0]!));
});

test("todos and tasks are separate blocks with a blank line between them", () => {
	const todos: Todo[] = [{ id: 1, subject: "One", status: "pending" }];
	const lines = dock(new Map(), defaultConfig(), [task({})], 1_000_000, todos).render(120).map(plain);
	const tasksAt = lines.findIndex((l) => /running/.test(l));
	assert.equal(lines[tasksAt - 1], "");
});

test("a finished list collapses to one line", () => {
	const lines = dock(new Map(), defaultConfig(), undefined, 1_000_000, [{ id: 1, subject: "x", status: "completed" }]).render(100).map(plain);
	assert.equal(lines.length, 2);
	assert.match(lines[0]!, /1\/1 \S all done$/);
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

const twoWorkers = [
	{ key: "1", agent: "worker", task: "Add the ms365 confirm list and bump plugin versions", model: "sonnet-5-5", startedAt: 1_000_000 - 32_000, tokens: 2_000, now: { tool: "read", target: "plugins/microsoft365/hooks/confirm-tools.json" } },
	{ key: "2", agent: "worker", task: "Wire pounce tools into omp approvals", model: "sonnet-5-5", startedAt: 1_000_000 - 32_000, tokens: 3_000, now: { tool: "bash", target: "cd /repo && cargo test --manifest-path launcher/Cargo.toml" } },
	{ key: "3", agent: "scout", task: "Map the \x1b[31mfleet\x1b[0m inspector", model: "haiku-5-5", startedAt: 1_000_000 - 95_000 },
];
const agentRows = (width: number, agents: unknown[] = twoWorkers) =>
	new TauDock(fakeTheme(), { config: () => defaultConfig(), statuses: () => new Map(), tasks: () => undefined, todos: () => undefined, agents: () => agents as never, now: () => 1_000_000 })
		.render(width)
		.map(plain)
		.filter((l) => /worker|scout/.test(l));

test("agents: one row each, in columns: task, what it does now, model, time, tokens", () => {
	const [a, b, c] = agentRows(150);
	assert.match(a!, /^ {2}agents {3}\S+ {1,2}worker +Add the ms365 confirm list.* +⠋ reading confirm-tools\.json +sonnet-5-5 +0:32 +2k +alt\+a inspect$/u);
	assert.match(b!, /⠋ running cargo test --manifest-path/u, "a command without its cd prefix");
	assert.match(c!, /scout +Map the fleet inspector +⠋ thinking… +haiku-5-5 +1:35/u, "no tool now: thinking; no control codes");
	for (const col of ["sonnet", "0:32"]) assert.equal(a!.indexOf(col), b!.indexOf(col), `${col} lines up`);
	assert.equal(a!.indexOf("⠋"), c!.indexOf("⠋"), "the activity column lines up");
	assert.deepEqual(new TauDock(fakeTheme(), { config: () => defaultConfig(), statuses: () => new Map(), tasks: () => undefined, todos: () => undefined, agents: () => [], now: () => 1 }).render(90), [], "none running: no section");
});

test("agents on a narrower screen: tokens go first, then the model, then the task; name, now and time stay", () => {
	const at110 = agentRows(110)[0]!;
	assert.match(at110, /sonnet-5-5 +0:32 +2k$/u, "everything fits; the hint needs a wider screen");
	const at84 = agentRows(84)[0]!;
	assert.match(at84, /Add the.*sonnet-5-5 +0:32$/u, "no tokens");
	const at78 = agentRows(78)[0]!;
	assert.ok(/Add the.*⠋ reading confirm.* +0:32$/u.test(at78) && !/sonnet/.test(at78), `no model: ${at78}`);
	const at62 = agentRows(62)[0]!;
	assert.match(at62, /worker +⠋ reading confirm-tools\.json +0:32$/u);
	for (const width of [150, 110, 84, 62, 40]) for (const l of agentRows(width)) assert.ok(visibleWidth(l) <= width, `@${width}: ${l}`);
});

const sized = (dockSize: "compact" | "normal" | "full", agents: unknown[], todos?: Todo[]) => {
	const config = { ...defaultConfig(), dockSize };
	return new TauDock(fakeTheme(), { config: () => config, statuses: () => new Map(), tasks: () => undefined, todos: () => todos, agents: () => agents as never, now: () => 1_000_000 })
		.render(120)
		.map(plain);
};
const sixAgents = Array.from({ length: 6 }, (_, i) => ({ key: String(i), agent: i % 2 ? "worker" : "scout", startedAt: 1_000_000 - (i + 1) * 10_000 }));
const manyTodos: Todo[] = [
	{ id: 1, subject: "Done one", status: "completed" },
	{ id: 2, subject: "Now doing", status: "in_progress" },
	...Array.from({ length: 6 }, (_, i): Todo => ({ id: i + 3, subject: `Later ${i + 1}`, status: "pending" })),
];

test("dock size normal: four agents and '+2 more'", () => {
	const lines = sized("normal", sixAgents);
	assert.equal(lines.filter((l) => /scout|worker/.test(l)).length, 4);
	assert.ok(lines.some((l) => /\+2 more/.test(l)));
});

test("dock size full: every agent, the finished todos on one line, every open one in list order, no '+n more'", () => {
	const lines = sized("full", sixAgents, [...manyTodos, { id: 9, subject: "Done later", status: "completed" }]);
	assert.equal(lines.filter((l) => /scout|worker/.test(l)).length, 6);
	assert.equal(lines.filter((l) => /Later \d/.test(l)).length, 6);
	assert.ok(!lines.some((l) => /more$|alt\+v all/.test(l)));
	assert.ok(!lines.some((l) => /Done one|Done later/.test(l)), "finished todos are not listed one by one");
	assert.match(lines[1]!, /^ {11}\u{f42e} +2 done$/u, "they fold into one line (oct-check)");
	assert.match(lines[2]!, /^ {11}● Now doing$/u);
	assert.match(lines[3]!, /^ {11}○ Later 1$/u);
	assert.match(lines[8]!, /^ {11}○ Later 6$/u);
});

test("dock size compact: one line per section", () => {
	const lines = sized("compact", sixAgents, manyTodos).filter((l) => l.trim() !== "");
	assert.equal(lines.length, 2, lines.join("\n"));
	assert.match(lines[0]!, /todos .* 1\/8 · 1 active · \S+ Now doing$/u);
	assert.match(lines[1]!, /agents .*6 · scout 0:10 · worker 0:20 · scout 0:30/u);
});

test("the agents section says how to inspect them at the right edge, only when there is room", () => {
	const agents = [{ key: "1", agent: "scout", startedAt: 1_000_000 - 21_000 }];
	const compact = sized("compact", agents).find((l) => /agents/.test(l))!;
	assert.match(compact, /scout .*0:21.* {2,}alt\+a inspect$/u);
	assert.equal(visibleWidth(compact), 120, "right-aligned");
	const wide = agentRows(140, agents)[0]!;
	assert.match(wide, /scout .*0:21 {3,}alt\+a inspect$/u);
	assert.equal(visibleWidth(wide), 140);
	const config = defaultConfig();
	const narrow = new TauDock(fakeTheme(), { config: () => config, statuses: () => new Map(), tasks: () => undefined, todos: () => undefined, agents: () => agents as never, now: () => 1_000_000 }).render(30).map(plain);
	assert.ok(!narrow.some((l) => /alt\+a/.test(l)), "no room: no hint");
});
