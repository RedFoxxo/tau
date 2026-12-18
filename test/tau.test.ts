// Wiring of src/tau.ts against a fake pi: which handlers exist when, and what they write.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "tau-wiring-"));
const { default: tau } = await import("../src/tau.ts");

type Handler = (event: unknown, ctx: unknown) => unknown;

function fakePi() {
	const handlers = new Map<string, Handler[]>();
	const appended: string[] = [];
	const api = {
		on(event: string, handler: Handler) {
			handlers.set(event, [...(handlers.get(event) ?? []), handler]);
			return () => {
				const rest = (handlers.get(event) ?? []).filter((h) => h !== handler);
				if (rest.length) handlers.set(event, rest);
				else handlers.delete(event);
			};
		},
		appendEntry: (type: string) => void appended.push(type),
		registerEntryRenderer() {},
		registerMarkdownTransformer() {},
		registerToolRenderer() {},
		registerShortcut() {},
		registerCommand() {},
		getCommands: () => [],
		getAllTools: () => [],
		getSettings: () => ({}),
		getSessionName: () => undefined,
		getThinkingLevel: () => "off",
		events: { on: () => () => {}, emit() {} },
	};
	const emit = async (event: string, payload: unknown, ctx: unknown) => {
		for (const handler of handlers.get(event) ?? []) await handler(payload, ctx);
	};
	return { api, handlers, appended, emit };
}

const headless = () => ({
	hasUI: false,
	mode: "print",
	cwd: "/work",
	model: undefined,
	sessionManager: { getEntries: () => [], getBranch: () => [], getSessionFile: () => undefined },
	getContextUsage: () => undefined,
	getSystemPrompt: () => "",
});

test("print and RPC runs: no turn entries are written to the session", async () => {
	const pi = fakePi();
	tau(pi.api as never);
	const ctx = headless();
	await pi.emit("session_start", { type: "session_start" }, ctx);
	await pi.emit("agent_start", {}, ctx);
	await pi.emit("message_start", { message: { role: "assistant" } }, ctx);
	await pi.emit("agent_settled", {}, ctx);
	assert.deepEqual(pi.appended, []);
	await pi.emit("session_shutdown", {}, ctx);
});

test("the per-chunk provider_stream_event handler exists only while a response waits for it", async () => {
	const pi = fakePi();
	tau(pi.api as never);
	const ctx = {
		...headless(),
		model: { api: "anthropic-messages", provider: "anthropic", id: "claude-opus-5-5", contextWindow: 1_000_000 },
		modelRegistry: { isUsingOAuth: () => true, getApiKeyForProvider: async () => undefined },
	};
	await pi.emit("session_start", { type: "session_start" }, ctx);
	assert.equal(pi.handlers.has("provider_stream_event"), false, "not registered at start");
	await pi.emit("before_provider_request", { payload: { model: "claude-opus-5-5" } }, ctx);
	await pi.emit("after_provider_response", { headers: { "anthropic-organization-id": "org-1", "anthropic-ratelimit-unified-5h-utilization": "0.3" } }, ctx);
	assert.equal(pi.handlers.has("provider_stream_event"), true, "registered after the response headers");
	await pi.emit("provider_stream_event", { provider: "anthropic", model: "claude-opus-5-5" }, ctx);
	assert.equal(pi.handlers.has("provider_stream_event"), false, "removed once the organisation is known");
	await pi.emit("session_shutdown", {}, ctx);
});

test("a new request drops a handler that never saw its stream event", async () => {
	const pi = fakePi();
	tau(pi.api as never);
	const ctx = { ...headless(), model: { api: "anthropic-messages", provider: "anthropic", id: "m", contextWindow: 1 }, modelRegistry: { isUsingOAuth: () => true, getApiKeyForProvider: async () => undefined } };
	await pi.emit("session_start", { type: "session_start" }, ctx);
	await pi.emit("before_provider_request", { payload: { model: "m" } }, ctx);
	await pi.emit("after_provider_response", { headers: { "anthropic-organization-id": "org-1" } }, ctx);
	await pi.emit("before_provider_request", { payload: { model: "m" } }, ctx);
	assert.equal(pi.handlers.has("provider_stream_event"), false);
	await pi.emit("session_shutdown", {}, ctx);
});
