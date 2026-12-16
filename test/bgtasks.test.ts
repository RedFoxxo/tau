import assert from "node:assert/strict";
import { test } from "node:test";
import { BgTasksClient, CHANGED_CHANNEL, isService, REQUEST_CHANNEL, RESPONSE_CHANNEL, servicePort, type BgTask, type EventBusLike } from "../src/integrations/bgtasks.ts";

/** A tiny synchronous bus plus a fake pi-background-tasks host service. */
function fakeHost(tasks: Array<Record<string, unknown>>, opts: { ready?: boolean } = {}) {
	const handlers = new Map<string, Set<(d: unknown) => void>>();
	const bus: EventBusLike = {
		emit(channel, data) {
			for (const h of handlers.get(channel) ?? []) h(data);
		},
		on(channel, handler) {
			if (!handlers.has(channel)) handlers.set(channel, new Set());
			handlers.get(channel)!.add(handler);
			return () => handlers.get(channel)!.delete(handler);
		},
	};
	const requests: Array<{ operation: string; payload: Record<string, unknown> }> = [];
	let ready = opts.ready ?? true;
	const counts = () => ({ running: tasks.filter((t) => t.status === "running").length, failed: 0, completed: 0, total: tasks.length });
	bus.on(REQUEST_CHANNEL, (data) => {
		const req = data as { request_id: string; operation: string; payload: Record<string, unknown>; schema_version: string };
		requests.push(req);
		assert.equal(req.schema_version, "pi-background-tasks.host-request.v1");
		const reply = (result: unknown) => bus.emit(RESPONSE_CHANNEL, { request_id: req.request_id, operation: req.operation, ok: true, result });
		const fail = (code: string) => bus.emit(RESPONSE_CHANNEL, { request_id: req.request_id, operation: req.operation, ok: false, error: { code, message: code } });
		if (req.operation === "subscribe") {
			if (!ready) return fail("UNAVAILABLE");
			assert.deepEqual(Object.keys(req.payload), ["clientId"]);
			return reply({ leaseId: "L1", activationId: "A1", sessionId: "S", revision: 1, observedAt: 0, counts: counts() });
		}
		assert.equal(req.payload.leaseId, "L1");
		assert.equal(req.payload.activationId, "A1");
		if (req.operation === "list") return reply({ tasks: tasks.map((task) => ({ task, seen: false })), nextCursor: null, counts: counts() });
		if (req.operation === "stop") return reply({ alreadyTerminal: false });
		return reply({});
	});
	return {
		bus,
		requests,
		makeReady() {
			ready = true;
			bus.emit(CHANGED_CHANNEL, { kind: "ready", activationId: "A1", counts: counts() });
		},
		changed() {
			bus.emit(CHANGED_CHANNEL, { kind: "changed", activationId: "A1", counts: counts() });
		},
	};
}

const tick = () => new Promise((r) => setImmediate(r));

test("subscribes, lists tasks and reports changes", async () => {
	const tasks: Array<Record<string, unknown>> = [{ id: "t1", name: "npm test", command: "npm test", status: "running", startTime: 100, isAgent: false }];
	const host = fakeHost(tasks);
	let changes = 0;
	const client = new BgTasksClient(host.bus, () => changes++);
	client.start();
	await tick();
	assert.equal(client.connected, true);
	assert.equal(client.tasks.length, 1);
	assert.equal(client.tasks[0]!.name, "npm test");
	assert.equal(client.tasks[0]!.status, "running");
	tasks.push({ id: "t2", command: "lint", status: "failed", startTime: 50, endTime: 60, exitCode: 1, isAgent: false });
	host.changed();
	await tick();
	assert.equal(client.tasks.length, 2);
	assert.equal(client.tasks[1]!.exitCode, 1);
	assert.ok(changes >= 2);
	client.dispose();
});

test("sequence numbers strictly increase per lease", async () => {
	const host = fakeHost([]);
	const client = new BgTasksClient(host.bus, () => {});
	client.start();
	await tick();
	host.changed();
	await tick();
	await client.stop("t1");
	const seqs = host.requests.filter((r) => r.operation !== "subscribe").map((r) => r.payload.sequence as number);
	assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b));
	assert.equal(new Set(seqs).size, seqs.length);
	client.dispose();
});

test("waits for the package's ready frame when it is not ready yet", async () => {
	const host = fakeHost([{ id: "t1", command: "x", status: "running", startTime: 0, isAgent: false }], { ready: false });
	const client = new BgTasksClient(host.bus, () => {});
	client.start();
	await tick();
	assert.equal(client.connected, false);
	host.makeReady();
	await tick();
	assert.equal(client.connected, true);
	assert.equal(client.tasks.length, 1);
	client.dispose();
});

test("without the package nothing happens and nothing throws", async () => {
	const bus: EventBusLike = { emit() {}, on: () => () => {} };
	const client = new BgTasksClient(bus, () => {});
	client.start();
	await tick();
	assert.equal(client.connected, false);
	assert.deepEqual(client.tasks, []);
	client.dispose();
});

test("dispose releases the lease and stops listening", async () => {
	const host = fakeHost([]);
	const client = new BgTasksClient(host.bus, () => {});
	client.start();
	await tick();
	client.dispose();
	assert.ok(host.requests.some((r) => r.operation === "unsubscribe"));
	const before = host.requests.length;
	host.changed();
	await tick();
	assert.equal(host.requests.length, before);
});

const bg = (command: string, name?: string): BgTask => ({ id: "t", command, ...(name ? { name } : {}), status: "running", startTime: 0, isAgent: false, seen: false });

test("services: a port in the command, a dev-server command, or 'server' in the name", () => {
	assert.equal(servicePort(bg("dotnet run --project RDA.Server --urls http://localhost:5099")), 5099);
	assert.equal(servicePort(bg("ng serve --port 4200")), 4200);
	assert.equal(servicePort(bg("node server.js --port=3000")), 3000);
	assert.equal(servicePort(bg("python -m http.server 8000")), undefined, "no port flag: unknown port, still a service");
	for (const command of ["ng serve", "npm run dev", "pnpm dev", "yarn start", "npx vite", "dotnet watch run", "python -m http.server 8000", "uvicorn app:main"]) {
		assert.ok(isService(bg(command)), command);
	}
	assert.ok(isService(bg("dotnet run", "RDA server on 5099")), "named a server");
});

test("jobs: builds, tests, lint and setup are not services", () => {
	for (const command of ["npm test", "npm run build", "npm run lint 2>&1 | tail -15", "docker compose -f dev-docs/compose.yaml up -d", "dotnet build", "mkdir -p out && cp -r dist out"]) {
		assert.ok(!isService(bg(command)), command);
	}
	assert.ok(!isService(bg("cd ~/Repos/SBP-RDA && docker compose up -d", "Stack: DB, Azurite, APK")));
});
