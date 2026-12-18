import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Fleet, isLive, launchTasks, splitModel, targetOf, type FleetDeps } from "../src/integrations/fleet.ts";
import { SessionLog } from "../src/integrations/session-log.ts";
import type { CallResult } from "../src/integrations/subagents.ts";

function fleet(overrides: Partial<FleetDeps> = {}) {
	const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
	let changes = 0;
	let now = 1_000_000;
	const f = new Fleet({
		call: async (method, params): Promise<CallResult> => {
			calls.push({ method, params });
			return { ok: true, data: {} };
		},
		onChange: () => changes++,
		now: () => now,
		parentSessionFile: () => undefined,
		contextWindow: (provider, model) => (provider === "anthropic-team" && model === "claude-sonnet-5-5" ? 200_000 : undefined),
		...overrides,
	});
	return { f, calls, changes: () => changes, tick: (ms: number) => (now += ms) };
}

const progress = (over: Record<string, unknown> = {}) => ({
	index: 0,
	agent: "worker",
	task: "Add the ms365 confirm list",
	status: "running",
	currentTool: "read",
	currentPath: "plugins/microsoft365/endpoints.json",
	toolCount: 3,
	turnCount: 2,
	model: "anthropic-team/claude-sonnet-5-5",
	thinking: "medium",
	inputTokens: 38_000,
	outputTokens: 4_000,
	window: 64_000,
	durationMs: 12_000,
	...over,
});

test("a foreground run: task and live activity from progress, then its outcome", () => {
	const { f, changes } = fleet();
	f.toolStart("call-1", { tasks: [{ agent: "worker", task: "Add the ms365 confirm list" }, { agent: "worker", task: "Wire pounce tools" }] });
	f.toolUpdate("call-1", { details: { runId: "run-a", progress: [progress(), progress({ index: 1, task: "Wire pounce tools", currentTool: "bash", currentPath: undefined, currentToolArgs: "cargo test" })] } });
	const [a, b] = f.workers();
	assert.equal(changes(), 1);
	assert.equal(a!.task, "Add the ms365 confirm list");
	assert.deepEqual(a!.now, { tool: "read", target: "plugins/microsoft365/endpoints.json" });
	assert.equal(b!.now?.target, "cargo test", "the arguments when there is no path");
	assert.equal(a!.provider, "anthropic-team");
	assert.equal(a!.model, "claude-sonnet-5-5");
	assert.equal(a!.effort, "medium");
	assert.equal(a!.contextTokens, 64_000);
	assert.equal(a!.contextWindow, 200_000);
	assert.equal(a!.runId, "run-a");
	assert.equal(a!.background, false);
	assert.ok(isLive(a!));

	f.toolEnd("call-1", { details: { runId: "run-a", results: [{ index: 0, agent: "worker", exitCode: 0, usage: { input: 40_000, output: 5_000, cost: 0.21, turns: 14 } }, { index: 1, agent: "worker", exitCode: 1, error: "boom" }] } }, false);
	const done = f.workers();
	assert.equal(done.find((w) => w.index === 0)!.state, "done");
	assert.equal(done.find((w) => w.index === 0)!.cost, 0.21);
	assert.equal(done.find((w) => w.index === 0)!.now, undefined, "a finished worker is not doing anything");
	assert.equal(done.find((w) => w.index === 1)!.state, "failed");
});

test("management calls are not launches", () => {
	assert.equal(launchTasks({ action: "status", id: "x" }), undefined);
	assert.deepEqual(launchTasks({ agent: "scout", task: "Map it" }), [{ agent: "scout", task: "Map it" }]);
	assert.deepEqual(launchTasks({ chain: [{ agent: "a", task: "1" }, { agent: "b" }] }), [{ agent: "a", task: "1" }, { agent: "b", task: undefined }]);
});

test("a background run: the task from its launch, its state from status, its cost from the cost report", async () => {
	const costReply = { ok: true as const, data: { children: [{ runId: "bg-1", agent: "scout", usage: { input: 132, output: 32_891, cacheRead: 4_283_522, cacheWrite: 123_674, cost: 0.168, turns: 65 } }] } };
	const { f, calls } = fleet({ call: async (method) => (method === "cost" ? costReply : { ok: true, data: {} }) });
	f.toolStart("call-2", { agent: "scout", task: "Map the fleet inspector", async: true });
	f.toolEnd("call-2", { details: { asyncId: "bg-1", background: true } }, false);
	f.status({
		asyncSnapshot: { runs: [{ id: "bg-1", label: "scout", state: "running", startedAt: 999_000, model: "anthropic-team/claude-haiku-5-5:low", activity: { currentTool: "bash", toolCount: 12, turnCount: 9 } }] },
		fleet: { entries: [{ agent: "scout", startedAt: 999_500, tokens: { input: 50, output: 9_000, window: 80_000 } }] },
	});
	let [w] = f.workers();
	assert.equal(w!.task, "Map the fleet inspector");
	assert.equal(w!.state, "running");
	assert.equal(w!.background, true);
	assert.equal(w!.model, "claude-haiku-5-5");
	assert.equal(w!.effort, "low");
	assert.deepEqual(w!.now, { tool: "bash" });
	assert.equal(w!.contextTokens, 80_000, "tokens from the fleet entry with the same agent and start");
	await new Promise((r) => setTimeout(r, 10)); // the cost read after the launch
	void calls;
	f.status({ asyncSnapshot: { runs: [{ id: "bg-1", label: "scout", state: "complete", startedAt: 999_000, endedAt: 1_180_000 }] } });
	[w] = f.workers();
	assert.equal(w!.state, "done");
	assert.equal(w!.cost, 0.168);
	assert.equal(w!.turns, 65);
});

test("remote controls ask pi-subagents with the run, the child and the mode", async () => {
	const { f, calls } = fleet();
	f.toolStart("c", { tasks: [{ agent: "a", task: "1" }, { agent: "b", task: "2" }], async: true });
	f.toolEnd("c", { details: { asyncId: "bg-2" } }, false);
	f.status({ asyncSnapshot: { runs: [{ id: "bg-2", state: "running", children: [{ id: "child-a", agent: "a", state: "running" }, { id: "child-b", agent: "b", state: "running" }] }] } });
	const b = f.workers().find((w) => w.agent === "b")!;
	await f.steer(b, "skip the tests", "follow_up");
	await f.stop(b);
	assert.deepEqual(calls.filter((c) => c.method !== "cost"), [
		{ method: "steer", params: { id: "bg-2", index: 1, message: "skip the tests", mode: "follow_up" } },
		{ method: "stop", params: { id: "bg-2", childId: "child-b" } },
	]);

	const fg = fleet();
	fg.f.toolStart("f", { agent: "worker", task: "x" });
	fg.f.toolUpdate("f", { details: { runId: "run-f", progress: [progress()] } });
	await fg.f.stop(fg.f.workers()[0]!);
	assert.deepEqual(fg.calls[0], { method: "interrupt", params: { id: "run-f" } }, "foreground runs are interrupted");
});

test("a background child's session file is found beside the main session, never outside it", () => {
	const dir = mkdtempSync(join(tmpdir(), "tau-fleet-"));
	const parent = join(dir, "main.jsonl");
	writeFileSync(parent, "");
	mkdirSync(join(dir, "main", "bg-3", "run-0"), { recursive: true });
	writeFileSync(join(dir, "main", "bg-3", "run-0", "session.jsonl"), `${JSON.stringify({ type: "model_change", provider: "p", modelId: "m", timestamp: new Date().toISOString() })}\n`);
	const { f } = fleet({ parentSessionFile: () => parent });
	f.status({ asyncSnapshot: { runs: [{ id: "bg-3", label: "scout", state: "running" }, { id: "../../etc", label: "evil", state: "running" }] } });
	const ok = f.workers().find((w) => w.agent === "scout");
	const evil = f.workers().find((w) => w.agent === "evil");
	assert.equal(ok!.sessionFile, join(dir, "main", "bg-3", "run-0", "session.jsonl"));
	assert.equal(evil!.sessionFile, undefined, "a run id that is not a plain name is never used in a path");
	assert.equal(f.workers().find((w) => w.agent === "scout")!.provider, "p", "read from its session file when it shows up");
	appendFileSync(join(dir, "main", "bg-3", "run-0", "session.jsonl"), `${JSON.stringify({ type: "model_change", provider: "q", modelId: "m", timestamp: new Date().toISOString() })}\n`);
	assert.ok(f.pollLogs(), "a live worker's new lines are picked up");
	assert.equal(f.workers().find((w) => w.agent === "scout")!.provider, "q");
});

test("a workflow lane finds its own run, session file and cost through the run's status.json", async () => {
	// pi-subagents 0.90: a parallel workflow runs each lane as its own run. The snapshot names a lane by
	// its workflow key ("task-1"), and its session lives under the lane's own run id, not the workflow's.
	const dir = mkdtempSync(join(tmpdir(), "tau-wf-"));
	const asyncDir = join(dir, "async", "wf-1");
	mkdirSync(asyncDir, { recursive: true });
	const sessionOf = (runId: string) => join(dir, "main", runId, "run-0", "session.jsonl");
	for (const runId of ["lane-a", "lane-b"]) {
		mkdirSync(join(dir, "main", runId, "run-0"), { recursive: true });
		writeFileSync(sessionOf(runId), `${JSON.stringify({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "t", name: "read", arguments: { path: `src/${runId}.ts` } }] } })}\n`);
	}
	writeFileSync(
		join(asyncDir, "status.json"),
		JSON.stringify({
			mode: "workflow",
			steps: [
				{ agent: "worker", status: "running", runId: "lane-a", workflowKey: "task-1", sessionFile: sessionOf("lane-a") },
				{ agent: "worker", status: "running", runId: "lane-b", workflowKey: "task-2", sessionFile: sessionOf("lane-b") },
			],
		}),
	);
	const costReply = { ok: true as const, data: { children: [{ runId: "lane-b", agent: "worker", usage: { input: 10, output: 2_000, cost: 0.05, turns: 4 } }] } };
	const { f } = fleet({ call: async (method) => (method === "cost" ? costReply : { ok: true, data: {} }), parentSessionFile: () => join(dir, "main.jsonl") });
	f.toolStart("c", { tasks: [{ agent: "worker", task: "A" }, { agent: "worker", task: "B" }], async: true });
	f.toolEnd("c", { details: { mode: "workflow", asyncId: "wf-1", asyncDir } }, false);
	const lanes = [{ id: "task-1", kind: "step", agent: "worker", state: "running" }, { id: "task-2", kind: "step", agent: "worker", state: "running" }];
	f.status({ asyncSnapshot: { runs: [{ id: "wf-1", kind: "workflow", state: "running", children: lanes }] } });
	const [a, b] = f.workers();
	assert.equal(a!.sessionFile, sessionOf("lane-a"));
	assert.equal(b!.sessionFile, sessionOf("lane-b"));
	assert.deepEqual(a!.now, { tool: "read", target: "src/lane-a.ts" }, "what it runs now, from its own session");
	await new Promise((r) => setTimeout(r, 10)); // the cost read after the launch
	f.status({ asyncSnapshot: { runs: [{ id: "wf-1", kind: "workflow", state: "complete", children: lanes.map((l) => ({ ...l, state: "complete" })) }] } });
	assert.equal(f.workers().find((w) => w.childId === "task-2")!.cost, 0.05, "the cost row of the lane's own run");
});

test("splitModel and targetOf", () => {
	assert.deepEqual(splitModel("anthropic-team/claude-haiku-5-5:low"), { provider: "anthropic-team", model: "claude-haiku-5-5", effort: "low" });
	assert.deepEqual(splitModel("llama.cpp/qwen/qwen3-coder"), { provider: "llama.cpp", model: "qwen/qwen3-coder" });
	assert.deepEqual(splitModel("gpt-5"), { model: "gpt-5" });
	assert.equal(targetOf("bash", { command: "cd /repo && cargo test\nmore" }), "cargo test");
	assert.equal(targetOf("read", { path: "src/a.ts" }), "src/a.ts");
});

test("the session log reads only what was appended, waits for a half-written line, and records failures", () => {
	const dir = mkdtempSync(join(tmpdir(), "tau-log-"));
	const path = join(dir, "session.jsonl");
	const entry = (o: object) => `${JSON.stringify({ timestamp: "2026-12-17T10:00:00.000Z", ...o })}\n`;
	writeFileSync(path, entry({ type: "model_change", provider: "anthropic-team", modelId: "claude-sonnet-5-5" }) + entry({ type: "thinking_level_change", thinkingLevel: "medium" }) + entry({ type: "message", message: { role: "user", content: [{ type: "text", text: "Fix the build" }] } }));
	const log = new SessionLog(path);
	assert.equal(log.read(), true);
	assert.equal(log.read(), false, "nothing new");
	assert.equal(log.stats.task, "Fix the build");
	const call = entry({ type: "message", message: { role: "assistant", content: [{ type: "thinking", thinking: "Run the tests first." }, { type: "toolCall", id: "t1", name: "bash", arguments: { command: "npm test" } }], usage: { input: 10, output: 20, cacheRead: 100, cacheWrite: 5, totalTokens: 135, cost: { total: 0.01 } } } });
	appendFileSync(path, call.slice(0, 40));
	log.read();
	assert.equal(log.steps.length, 0, "half a line waits");
	appendFileSync(path, call.slice(40));
	log.read();
	assert.equal(log.current?.name, "bash", "running until its result arrives");
	appendFileSync(path, entry({ type: "message", message: { role: "toolResult", toolCallId: "t1", isError: true, content: [{ type: "text", text: "\n1 failing test\nmore" }] } }));
	log.read();
	assert.equal(log.current, undefined);
	const tool = log.steps.find((s) => s.kind === "tool");
	assert.deepEqual(tool && tool.kind === "tool" ? { ok: tool.ok, error: tool.error, lines: tool.lines } : undefined, { ok: false, error: "1 failing test", lines: 3 });
	assert.deepEqual([log.stats.turns, log.stats.tools, log.stats.cost, log.stats.contextTokens], [1, 1, 0.01, 135]);
	assert.equal(new SessionLog(join(dir, "missing.jsonl")).read(), true, "a missing file reports an error once");
});

test("end states: partial, paused and unknown states are finished, never stuck running", () => {
	const { f } = fleet();
	f.status({ asyncSnapshot: { runs: [
		{ id: "r1", label: "a", state: "partial" },
		{ id: "r2", label: "b", state: "paused" },
		{ id: "r3", label: "c", state: "something-new" },
		{ id: "r4", label: "d", state: "running" },
	] } });
	const live = f.workers().filter(isLive).map((w) => w.agent);
	assert.deepEqual(live, ["d"]);
	assert.equal(f.workers().find((w) => w.agent === "b")!.state, "paused");
});

test("a run that leaves the snapshot has ended, even when it was the last one", () => {
	const { f } = fleet();
	f.status({ asyncSnapshot: { runs: [{ id: "r1", label: "scout", state: "running" }] } });
	f.status({ fleet: { entries: [] } }); // no snapshot at all says nothing
	assert.equal(f.workers()[0]!.state, "running");
	f.status({ asyncSnapshot: { runs: [] } });
	assert.equal(f.workers()[0]!.state, "done");
	assert.equal(f.workers()[0]!.now, undefined);
});

test("a foreground call that ends without results (Esc) ends its workers; management calls make none", () => {
	const { f } = fleet();
	f.toolStart("c", { tasks: [{ agent: "a", task: "1" }, { agent: "b", task: "2" }] });
	f.toolUpdate("c", { details: { runId: "run", progress: [progress({ index: 0, agent: "a" }), progress({ index: 1, agent: "b" })] } });
	f.toolEnd("c", { content: [{ type: "text", text: "aborted" }] }, true);
	assert.deepEqual(f.workers().map((w) => w.state), ["stopped", "stopped"]);
	f.toolStart("m", { action: "status", id: "run" });
	f.toolUpdate("m", { details: { progress: [progress()] } });
	f.toolEnd("m", { details: { results: [{ index: 0, agent: "x", exitCode: 0 }] } }, false);
	assert.equal(f.workers().length, 2, "a status call is not a worker");
});

test("control codes in tool names, agents and targets are stripped where they enter", () => {
	const { f } = fleet();
	f.toolStart("c", { agent: "worker", task: "x" });
	f.toolUpdate("c", { details: { runId: "run", progress: [progress({ agent: "wor\x1b[2Jker", currentTool: "ba\x1b]0;pwned\x07sh", currentPath: "a\nb\x9b31m.ts" })] } });
	const [w] = f.workers();
	assert.equal(w!.agent, "worker");
	assert.equal(w!.now?.tool, "bash");
	assert.equal(w!.now?.target, "a\nb31m.ts", "newlines stay here; one-line cells fold them");
	const dir = mkdtempSync(join(tmpdir(), "tau-log-"));
	const path = join(dir, "s.jsonl");
	writeFileSync(path, `${JSON.stringify({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "1", name: "re\x1b[31mad\n", arguments: {} }] } })}\n`);
	const log = new SessionLog(path);
	log.read();
	assert.equal(log.current?.name, "read");
});

test("run ids that could climb out of the session folder are refused", () => {
	const { f } = fleet({ parentSessionFile: () => "/tmp/x/main.jsonl" });
	f.status({ asyncSnapshot: { runs: [{ id: "..", label: "a", state: "running" }, { id: ".", label: "b", state: "running" }] } });
	assert.ok(f.workers().every((w) => w.sessionFile === undefined));
});

test("a character split across two reads stays whole", () => {
	const dir = mkdtempSync(join(tmpdir(), "tau-log-"));
	const path = join(dir, "s.jsonl");
	const line = Buffer.from(`${JSON.stringify({ type: "message", message: { role: "user", content: [{ type: "text", text: "café ✓" }] } })}\n`);
	const cut = line.indexOf(Buffer.from("✓")) + 1; // in the middle of ✓'s bytes
	writeFileSync(path, line.subarray(0, cut));
	const log = new SessionLog(path);
	log.read();
	appendFileSync(path, line.subarray(cut));
	log.read();
	assert.equal(log.stats.task, "café ✓");
});

test("the session log keeps a capped copy of large texts and tool arguments", () => {
	const dir = mkdtempSync(join(tmpdir(), "tau-log-"));
	const path = join(dir, "session.jsonl");
	const big = "x".repeat(50_000);
	writeFileSync(path, `${JSON.stringify({ type: "message", message: { role: "assistant", content: [{ type: "text", text: big }, { type: "toolCall", id: "w", name: "write", arguments: { path: "a.ts", content: big } }] } })}\n`);
	const log = new SessionLog(path);
	log.read();
	const text = log.steps.find((s) => s.kind === "text");
	const tool = log.steps.find((s) => s.kind === "tool");
	assert.ok(text && text.kind === "text" && text.text.length <= 8_000);
	assert.ok(tool && tool.kind === "tool" && (tool.args.content as string).length <= 2_000 && tool.args.path === "a.ts");
});
