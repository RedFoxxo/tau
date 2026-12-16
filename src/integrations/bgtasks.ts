// Client for pi-background-tasks' host interface (EventBus API v1): the
// package's official surface for front ends that show a background-jobs panel.
// Tau subscribes once, listens to the small "changed" invalidations and
// refetches the task list. It never touches the package's internals.
//
// Contract: pi-background-tasks/docs/api/eventbus-host-v1.md

export const REQUEST_CHANNEL = "pi-background-tasks:host:request:v1";
export const RESPONSE_CHANNEL = "pi-background-tasks:host:response:v1";
export const CHANGED_CHANNEL = "pi-background-tasks:host:changed:v1";
const REQUEST_SCHEMA = "pi-background-tasks.host-request.v1";
const CLIENT_ID = "tau";
const TIMEOUT_MS = 3_000;
const PAGE = 20;

export interface EventBusLike {
	emit(channel: string, data: unknown): void;
	on(channel: string, handler: (data: unknown) => void): () => void;
}

export type TaskStatus = "running" | "completed" | "failed" | "killed";

export interface BgTask {
	readonly id: string;
	readonly name?: string;
	readonly command: string;
	readonly status: TaskStatus;
	readonly startTime: number;
	readonly endTime?: number;
	readonly exitCode?: number | null;
	readonly isAgent: boolean;
	/** Finished and already acknowledged in the package's own dock or footer. */
	readonly seen: boolean;
}

export interface BgCounts {
	readonly running: number;
	readonly failed: number;
	readonly completed: number;
	readonly total: number;
}

type Response = { request_id: string; ok: boolean; result?: unknown; error?: { code: string; message: string } };

export class BgTasksClient {
	tasks: readonly BgTask[] = [];
	counts: BgCounts | undefined;
	/** True once the package answered; false when it is not installed or not ready. */
	connected = false;

	private readonly bus: EventBusLike;
	private readonly onChange: () => void;
	private lease: { leaseId: string; activationId: string } | undefined;
	private sequence = 0;
	private nextId = 0;
	private readonly pending = new Map<string, (r: Response | undefined) => void>();
	private unsubscribers: Array<() => void> = [];
	private refreshing = false;
	private refreshAgain = false;
	private disposed = false;

	constructor(bus: EventBusLike, onChange: () => void) {
		this.bus = bus;
		this.onChange = onChange;
	}

	start(): void {
		this.unsubscribers.push(
			this.bus.on(RESPONSE_CHANNEL, (data) => this.handleResponse(data)),
			this.bus.on(CHANGED_CHANNEL, (data) => this.handleChanged(data)),
		);
		void this.subscribe();
	}

	dispose(): void {
		this.disposed = true;
		if (this.lease) void this.leaseRequest("unsubscribe", {});
		for (const off of this.unsubscribers) off();
		this.unsubscribers = [];
		for (const resolve of this.pending.values()) resolve(undefined);
		this.pending.clear();
		this.lease = undefined;
	}

	/** Stops a running task through the package; resolves when it has settled. */
	async stop(taskId: string): Promise<boolean> {
		const r = await this.leaseRequest("stop", { taskId });
		return r?.ok === true;
	}

	private async subscribe(): Promise<void> {
		const r = await this.request("subscribe", { clientId: CLIENT_ID });
		if (!r?.ok) return; // Not installed, or not ready yet: a "ready" frame will bring us back.
		const result = r.result as { leaseId: string; activationId: string; counts: BgCounts };
		this.lease = { leaseId: result.leaseId, activationId: result.activationId };
		this.sequence = 0;
		this.connected = true;
		this.counts = result.counts;
		await this.refresh();
	}

	private handleChanged(data: unknown): void {
		const frame = data as { kind?: string; activationId?: string; counts?: BgCounts };
		if (this.disposed || !frame || typeof frame !== "object") return;
		if (frame.kind === "closed") {
			if (frame.activationId === this.lease?.activationId) this.reset();
			return;
		}
		if (frame.kind === "ready" || frame.activationId !== this.lease?.activationId) {
			// A fresh activation (startup, reload): take a new lease there.
			this.reset();
			void this.subscribe();
			return;
		}
		if (frame.counts) this.counts = frame.counts;
		void this.refresh();
	}

	/** Refetches the first page; coalesces bursts so at most one list is in flight. */
	private async refresh(): Promise<void> {
		if (this.refreshing) {
			this.refreshAgain = true;
			return;
		}
		this.refreshing = true;
		try {
			do {
				this.refreshAgain = false;
				const r = await this.leaseRequest("list", { limit: PAGE });
				if (!r?.ok) {
					if (r?.error && ["LEASE_INVALID", "ACTIVATION_MISMATCH", "CLOSED"].includes(r.error.code)) this.reset();
					return;
				}
				const result = r.result as { tasks: Array<{ task: Record<string, unknown>; seen: boolean }>; counts: BgCounts };
				this.tasks = result.tasks.map((view) => toTask(view.task, view.seen));
				this.counts = result.counts;
				this.onChange();
			} while (this.refreshAgain && !this.disposed);
		} finally {
			this.refreshing = false;
		}
	}

	private reset(): void {
		this.lease = undefined;
		this.connected = false;
		this.tasks = [];
		this.counts = undefined;
		this.onChange();
	}

	private leaseRequest(operation: string, payload: Record<string, unknown>): Promise<Response | undefined> {
		if (!this.lease) return Promise.resolve(undefined);
		this.sequence += 1;
		return this.request(operation, { ...payload, ...this.lease, sequence: this.sequence });
	}

	private request(operation: string, payload: Record<string, unknown>): Promise<Response | undefined> {
		if (this.disposed && operation !== "unsubscribe") return Promise.resolve(undefined);
		const requestId = `tau-${++this.nextId}`;
		return new Promise((resolve) => {
			const timer = setTimeout(() => {
				this.pending.delete(requestId);
				resolve(undefined);
			}, TIMEOUT_MS);
			timer.unref?.();
			// Register before emitting: the bus may answer synchronously.
			this.pending.set(requestId, (r) => {
				clearTimeout(timer);
				resolve(r);
			});
			this.bus.emit(REQUEST_CHANNEL, { schema_version: REQUEST_SCHEMA, request_id: requestId, operation, payload });
		});
	}

	private handleResponse(data: unknown): void {
		const frame = data as Response;
		if (!frame || typeof frame !== "object" || typeof frame.request_id !== "string") return;
		const resolve = this.pending.get(frame.request_id);
		if (!resolve) return; // Another client's answer.
		this.pending.delete(frame.request_id);
		resolve(frame);
	}
}

function toTask(raw: Record<string, unknown>, seen: boolean): BgTask {
	const str = (v: unknown) => (typeof v === "string" ? v : undefined);
	const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
	const status = raw.status;
	return {
		id: String(raw.id ?? ""),
		name: str(raw.name),
		command: str(raw.command) ?? "",
		status: status === "completed" || status === "failed" || status === "killed" ? status : "running",
		startTime: num(raw.startTime) ?? 0,
		endTime: num(raw.endTime),
		exitCode: typeof raw.exitCode === "number" || raw.exitCode === null ? (raw.exitCode as number | null) : undefined,
		isAgent: raw.isAgent === true,
		seen,
	};
}

// ---- Services and jobs -------------------------------------------------------
// The package calls everything started in the background a task. For the dock,
// a dev server is a service: it should keep running, so it is shown with its
// port while up and only flagged when it crashes. Everything else is a job.

/** The port a service listens on, from flags such as --urls http://localhost:5099 or --port 4200. */
export function servicePort(task: BgTask): number | undefined {
	const match =
		/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::\]|\*):(\d{2,5})\b/.exec(task.command) ??
		/--(?:port|urls?)[= ](?:\S*:)?(\d{2,5})\b/.exec(task.command);
	return match ? Number(match[1]) : undefined;
}

const SERVICE_COMMAND =
	/\b(?:ng serve|(?:npm|pnpm|yarn|bun) (?:run )?(?:dev|start|serve)\b|vite\b(?! build)|next (?:dev|start)|nuxt dev|dotnet watch|uvicorn|gunicorn|flask run|rails s(?:erver)?\b|http\.server|http-server|live-server|serve -s)/;

/** A long-running server rather than a job that finishes. */
export function isService(task: BgTask): boolean {
	return servicePort(task) !== undefined || SERVICE_COMMAND.test(task.command) || /\bserver\b/i.test(task.name ?? "");
}
