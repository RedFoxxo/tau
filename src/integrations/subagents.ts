// Client for pi-subagents' in-process event-bus RPC (v1): the package's
// official surface for hosts that show running subagents (docs/extension-api.md,
// "In-process event-bus RPC" and "Refresh a host view without polling").
// Tau reads `status` (its `fleet` display records) when the package is ready
// and again whenever one of its change events fires, coalesced. It never
// touches the package's internals and never spawns or stops anything.

import type { EventBusLike } from "./bgtasks.ts";

export const READY_CHANNEL = "subagents:rpc:v1:ready";
export const REQUEST_CHANNEL = "subagents:rpc:v1:request";
const REPLY_PREFIX = "subagents:rpc:v1:reply:";
/** Used until `ping` names the change events. */
const DEFAULT_EVENTS = ["subagent:jobs-changed", "subagent:async-started", "subagent:child-status", "subagent:async-complete", "subagent:process-terminal"];
const TIMEOUT_MS = 3_000;
const COALESCE_MS = 250;

export interface RunningAgent {
	/** Opaque display key from the package (not a run id). */
	readonly key: string;
	readonly agent: string;
	readonly role?: string;
	readonly model?: string;
	readonly goal?: string;
	/** Date.now() when it started, if known. */
	readonly startedAt?: number;
	/** Tokens used so far. */
	readonly tokens?: number;
}

export class SubagentsClient {
	agents: readonly RunningAgent[] = [];
	totalActive = 0;

	private readonly bus: EventBusLike;
	private readonly onChange: () => void;
	private readonly coalesceMs: number;
	private readonly unsubscribe: Array<() => void> = [];
	private eventNames = new Set<string>();
	private timer: ReturnType<typeof setTimeout> | undefined;
	private reading = false;
	private again = false;
	private disposed = false;
	private seq = 0;
	/** Cancels for requests still waiting for a reply. */
	private readonly pending = new Set<() => void>();

	constructor(bus: EventBusLike, onChange: () => void, coalesceMs = COALESCE_MS) {
		this.bus = bus;
		this.onChange = onChange;
		this.coalesceMs = coalesceMs;
	}

	start(): void {
		this.unsubscribe.push(this.bus.on(READY_CHANNEL, () => void this.connect()));
		this.listen(DEFAULT_EVENTS);
		void this.connect(); // the package may already be ready
	}

	dispose(): void {
		this.disposed = true;
		if (this.timer) clearTimeout(this.timer);
		for (const off of this.unsubscribe.splice(0)) off();
		for (const cancel of [...this.pending]) cancel();
	}

	private async connect(): Promise<void> {
		const ping = (await this.request("ping")) as { events?: Record<string, unknown>; capabilities?: { events?: Record<string, unknown> } } | undefined;
		const named = ping?.events ?? ping?.capabilities?.events;
		if (named) this.listen(Object.values(named).filter((v): v is string => typeof v === "string" && v.startsWith("subagent:")));
		this.schedule();
	}

	private listen(names: readonly string[]): void {
		for (const name of names) {
			if (this.eventNames.has(name)) continue;
			this.eventNames.add(name);
			this.unsubscribe.push(this.bus.on(name, () => this.schedule()));
		}
	}

	/** One status read per burst of events; a change during a read triggers one more. */
	private schedule(): void {
		if (this.disposed) return;
		if (this.reading) {
			this.again = true;
			return;
		}
		if (this.timer) return;
		this.timer = setTimeout(() => {
			this.timer = undefined;
			void this.read();
		}, this.coalesceMs);
		this.timer.unref?.();
	}

	private async read(): Promise<void> {
		this.reading = true;
		try {
			const data = (await this.request("status")) as { fleet?: { entries?: unknown; totalActive?: unknown } } | undefined;
			const fleet = data?.fleet;
			if (!fleet) return;
			const all = Array.isArray(fleet.entries) ? fleet.entries.flatMap(toAgent) : [];
			// A "workflow" entry is the container a parallel or scripted run lives in, not an agent.
			const containers = all.filter((a) => a.agent === "workflow").length;
			this.agents = all.filter((a) => a.agent !== "workflow");
			const total = typeof fleet.totalActive === "number" ? fleet.totalActive : all.length;
			this.totalActive = Math.max(this.agents.length, total - containers);
			this.onChange();
		} finally {
			this.reading = false;
			if (this.again) {
				this.again = false;
				this.schedule();
			}
		}
	}

	/** One RPC call; resolves undefined on failure, timeout or when the package is absent. */
	private request(method: string): Promise<unknown> {
		if (this.disposed) return Promise.resolve(undefined);
		const requestId = `tau-${process.pid}-${++this.seq}`;
		return new Promise((resolve) => {
			let off: (() => void) | undefined;
			const done = (value: unknown) => {
				clearTimeout(timeout);
				off?.();
				this.pending.delete(cancel);
				resolve(value);
			};
			const cancel = () => done(undefined);
			this.pending.add(cancel);
			const timeout = setTimeout(() => done(undefined), TIMEOUT_MS);
			timeout.unref?.();
			off = this.bus.on(`${REPLY_PREFIX}${requestId}`, (reply) => {
				const r = reply as { success?: boolean; data?: unknown };
				done(r?.success ? r.data : undefined);
			});
			this.bus.emit(REQUEST_CHANNEL, { version: 1, requestId, method, params: {} });
		});
	}
}

function toAgent(raw: unknown): RunningAgent[] {
	if (!raw || typeof raw !== "object") return [];
	const e = raw as Record<string, unknown>;
	if (typeof e.key !== "string" || typeof e.agent !== "string") return [];
	const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
	const tokens = (e.tokens as { total?: unknown } | undefined)?.total;
	const started = typeof e.startedAt === "number" ? e.startedAt : typeof e.startedAt === "string" ? Date.parse(e.startedAt) : Number.NaN;
	return [
		{
			key: e.key,
			agent: e.agent,
			...(str(e.role) ? { role: str(e.role) } : {}),
			...(str(e.model) ? { model: str(e.model) } : {}),
			...(str(e.goal) ? { goal: str(e.goal) } : {}),
			...(Number.isFinite(started) ? { startedAt: started } : {}),
			...(typeof tokens === "number" ? { tokens } : {}),
		},
	];
}
