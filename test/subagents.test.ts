import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventBusLike } from "../src/integrations/bgtasks.ts";
import { READY_CHANNEL, REQUEST_CHANNEL, SubagentsClient } from "../src/integrations/subagents.ts";

const tick = () => new Promise((r) => setTimeout(r, 0));

function fakeHost(entries: Array<Record<string, unknown>>) {
	const handlers = new Map<string, Set<(data: unknown) => void>>();
	const bus: EventBusLike = {
		emit(channel, data) {
			for (const h of [...(handlers.get(channel) ?? [])]) h(data);
		},
		on(channel, handler) {
			if (!handlers.has(channel)) handlers.set(channel, new Set());
			handlers.get(channel)!.add(handler);
			return () => handlers.get(channel)!.delete(handler);
		},
	};
	let statusReads = 0;
	bus.on(REQUEST_CHANNEL, (data) => {
		const req = data as { requestId: string; method: string };
		const reply = (payload: unknown) => bus.emit(`subagents:rpc:v1:reply:${req.requestId}`, { version: 1, requestId: req.requestId, success: true, data: payload });
		if (req.method === "ping") reply({ events: { jobsChanged: "subagent:jobs-changed", asyncComplete: "subagent:async-complete" } });
		if (req.method === "status") {
			statusReads++;
			reply({ text: "…", fleet: { version: 1, entries, totalActive: entries.length, omitted: 0 } });
		}
	});
	return { bus, entries, statusReads: () => statusReads };
}

test("reads the fleet once ready, and again when a change event fires", async () => {
	const host = fakeHost([{ key: "k1", agent: "scout", role: "scout", goal: "Research pi rendering hooks", startedAt: 1_000, tokens: { input: 900, output: 100, total: 1_000 } }]);
	let changes = 0;
	const client = new SubagentsClient(host.bus, () => changes++, 0);
	client.start();
	host.bus.emit(READY_CHANNEL, { version: 1 });
	await tick();
	await tick();
	assert.deepEqual(client.agents, [{ key: "k1", agent: "scout", role: "scout", goal: "Research pi rendering hooks", startedAt: 1_000, tokens: 1_000 }]);
	assert.equal(client.totalActive, 1);
	assert.ok(changes > 0);
	host.entries.length = 0;
	host.bus.emit("subagent:jobs-changed", { version: 1 });
	await tick();
	await tick();
	assert.deepEqual(client.agents, []);
	client.dispose();
});

test("without pi-subagents nothing happens and nothing throws", async () => {
	const handlers = new Map<string, (d: unknown) => void>();
	const bus: EventBusLike = { emit() {}, on: (c, h) => (handlers.set(c, h), () => handlers.delete(c)) };
	const client = new SubagentsClient(bus, () => {}, 0);
	client.start();
	await tick();
	assert.deepEqual(client.agents, []);
	client.dispose();
	assert.equal(handlers.size, 0, "listeners released");
});

test("the workflow container is not an agent: hidden and not counted", async () => {
	const host = fakeHost([{ key: "w", agent: "workflow" }, { key: "a", agent: "scout" }, { key: "b", agent: "worker" }]);
	const client = new SubagentsClient(host.bus, () => {}, 0);
	client.start();
	host.bus.emit(READY_CHANNEL, {});
	await tick();
	await tick();
	assert.deepEqual(client.agents.map((a) => a.key), ["a", "b"]);
	assert.equal(client.totalActive, 2);
	client.dispose();
});

test("malformed fleet entries are skipped", async () => {
	const host = fakeHost([{ key: "ok", agent: "worker" }, { agent: "no key" }, "junk" as never]);
	const client = new SubagentsClient(host.bus, () => {}, 0);
	client.start();
	host.bus.emit(READY_CHANNEL, {});
	await tick();
	await tick();
	assert.deepEqual(client.agents.map((a) => a.key), ["ok"]);
	client.dispose();
});
