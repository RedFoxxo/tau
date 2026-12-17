import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { defaultConfig } from "../src/core/config.ts";
import { Fleet } from "../src/integrations/fleet.ts";
import type { CallResult } from "../src/integrations/subagents.ts";
import type { Step } from "../src/integrations/session-log.ts";
import { getKit } from "../src/ui/design.ts";
import { clean, columnsFor, groupSteps, InspectorView, rosterLines, textLines } from "../src/ui/inspector.ts";
import { fakeTheme } from "./fixtures.ts";

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const kit = getKit(fakeTheme(), "nova", "nerd");

function setup() {
	const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
	const fleet = new Fleet({
		call: async (method, params): Promise<CallResult> => {
			calls.push({ method, params });
			return method === "steer" ? { ok: true, data: {} } : { ok: false, error: "nope" };
		},
		onChange: () => {},
		now: () => 1_000_000,
		parentSessionFile: () => undefined,
		contextWindow: () => 200_000,
	});
	fleet.toolStart("c1", { tasks: [{ agent: "worker", task: "Add the ms365 confirm list" }, { agent: "reviewer", task: "Review it" }], async: true });
	fleet.toolEnd("c1", { details: { asyncId: "bg-1" } }, false);
	fleet.status({
		asyncSnapshot: {
			runs: [{ id: "bg-1", state: "running", startedAt: 970_000, children: [
				{ id: "a", agent: "worker", state: "running", model: "anthropic-team/claude-sonnet-5-5", thinking: "medium", activity: { currentTool: "bash", toolCount: 4 } },
				{ id: "b", agent: "reviewer", state: "complete", model: "llama.cpp/qwen3-coder-30b", endedAt: 990_000 },
			] }],
		},
	});
	const renders: number[] = [];
	const view = new InspectorView({ requestRender: () => renders.push(1), terminal: { rows: 40 } }, fakeTheme(), { fleet, config: () => defaultConfig(), now: () => 1_000_000, refresh: () => {} }, () => {});
	return { fleet, view, calls };
}

test("every line of the inspector is exactly the overlay's width, at any width", () => {
	const { view } = setup();
	for (const width of [60, 80, 120, 180]) {
		const lines = view.render(width);
		for (const line of lines) assert.equal(visibleWidth(line), width, `@${width}: ${JSON.stringify(plain(line))}`);
		assert.ok(plain(lines.join("\n")).includes("worker"), `@${width}`);
	}
	view.dispose();
});

test("the header and every row share one grid: each title sits over its values", () => {
	const { fleet } = setup();
	const [header, ...rows] = rosterLines(kit, fleet.workers(), undefined, 140, 1_000_000, "⠋").map(plain);
	for (const title of ["agent", "task", "model", "time"]) {
		const col = header!.indexOf(title);
		assert.ok(col > 0, title);
		for (const row of rows) assert.notEqual(row[col], " ", `${title} column starts with a value in: ${row}`);
	}
	assert.match(rows[0]!, /⠋ {2}worker/u, "the running one spins, one cell like ✓");
	assert.match(rows[1]!, /✓ {2}reviewer/u);
});

test("narrow overlays drop provider, thinking, then context, then model; agent, task, time and cost stay", () => {
	const keys = (inner: number) => columnsFor(inner).columns.map((c) => c.key);
	assert.ok(keys(170).includes("provider"));
	assert.deepEqual(keys(74).filter((k) => !["mark", "status"].includes(k)), ["agent", "task", "model", "time", "cost"]);
	assert.deepEqual(keys(50).filter((k) => !["mark", "status"].includes(k)), ["agent", "task", "time", "cost"]);
});

test("text from a worker can't move the cursor or recolour the screen", () => {
	assert.equal(clean("ok\x1b[2J\x1b[31mred\x1b]8;;http://x\x07link\x1b]8;;\x07\u0007\tend"), "okredlink  end");
});

test("a final report becomes a short summary, not raw JSON", () => {
	const report = JSON.stringify({ criteriaSatisfied: [{ id: "c1", status: "satisfied", evidence: "Report written" }], commandsRun: [{ command: "cargo test", result: "failed", summary: "1 failed" }], changedFiles: ["/a/b/plugin.json"], residualRisks: ["slug not verified"] });
	const lines = textLines(kit, `Done.\n\n**Main findings**\n- one\n- two\n\n\`\`\`acceptance-report\n${report}\n\`\`\``, 100).map(plain);
	assert.ok(lines.some((l) => l.trim() === "Main findings"), "a heading");
	assert.ok(lines.some((l) => /• one/.test(l)), "bullets");
	assert.ok(lines.some((l) => /✓ satisfied +Report written/.test(l)));
	assert.ok(lines.some((l) => /✗ failed +cargo test · 1 failed/.test(l)));
	assert.ok(lines.some((l) => /Changed +plugin\.json/.test(l)));
	assert.ok(lines.some((l) => /Risks +• slug not verified/.test(l)));
	assert.ok(!lines.some((l) => l.includes("{")), "no JSON left");
});

test("steps group under the note before them; hiding thinking keeps the calls", () => {
	const steps: Step[] = [
		{ kind: "thinking", text: "read first" },
		{ kind: "tool", id: "1", name: "read", args: { path: "a.ts" }, ok: true, lines: 3 },
		{ kind: "tool", id: "2", name: "bash", args: { command: "npm test" }, ok: false, lines: 9, error: "1 failing" },
		{ kind: "text", text: "Fixed." },
		{ kind: "tool", id: "3", name: "edit", args: { path: "a.ts" } },
	];
	assert.deepEqual(groupSteps(steps, true).map((g) => [g.note?.kind, g.tools.length]), [["thinking", 2], ["text", 0], [undefined, 1]]);
	assert.deepEqual(groupSteps(steps, false).map((g) => [g.note?.kind, g.tools.length]), [[undefined, 2], ["text", 0], [undefined, 1]]);
});

test("steer asks pi-subagents with the message and mode; stop needs a confirmation", async () => {
	const { view, calls } = setup();
	view.handleInput("s");
	for (const ch of "skip the tests") view.handleInput(ch);
	view.handleInput("\t"); // when it would finish
	view.handleInput("\r");
	await new Promise((r) => setTimeout(r, 5));
	assert.deepEqual(calls.find((c) => c.method === "steer")?.params, { id: "bg-1", index: 0, message: "skip the tests", mode: "follow_up" });
	view.handleInput("D");
	assert.ok(plain(view.render(120).join("\n")).includes("Stop worker? It ends now"), "asks first");
	view.handleInput("\x1b"); // no
	assert.equal(calls.filter((c) => c.method === "stop").length, 0);
	view.handleInput("D");
	view.handleInput("y");
	await new Promise((r) => setTimeout(r, 5));
	assert.deepEqual(calls.find((c) => c.method === "stop")?.params, { id: "bg-1", childId: "a" });
	assert.ok(plain(view.render(120).join("\n")).includes("Not stopped: nope"), "pi-subagents' answer is shown");
	view.dispose();
});

test("many agents: the list scrolls around the selected one and the keys stay on screen", () => {
	const fleet = new Fleet({ call: async () => ({ ok: true, data: {} }), onChange: () => {}, now: () => 1_000_000, parentSessionFile: () => undefined, contextWindow: () => undefined });
	fleet.status({ asyncSnapshot: { runs: Array.from({ length: 25 }, (_, i) => ({ id: `r${i}`, label: `agent${i}`, state: "running", startedAt: 900_000 + i })) } });
	const view = new InspectorView({ requestRender: () => {}, terminal: { rows: 30 } }, fakeTheme(), { fleet, config: () => defaultConfig(), now: () => 1_000_000, refresh: () => {} }, () => {});
	for (let i = 0; i < 20; i++) view.handleInput("\x1b[B");
	const lines = view.render(120).map(plain);
	assert.ok(lines.length <= Math.floor(30 * 0.92), `fits the overlay: ${lines.length}`);
	assert.ok(lines.some((l) => /↑ \d+ more/.test(l)) && lines.some((l) => /↓ \d+ more/.test(l)));
	assert.ok(lines.some((l) => /› .*agent20/.test(l)), "the selected one is in view");
	assert.ok(lines.some((l) => /Esc close/.test(l)), "the keys are still there");
	view.dispose();
});
