// The fleet: every subagent of this session, live and recently finished, with
// what the dock and the inspector show about it. It only reads what pi and
// pi-subagents already publish, and merges it:
//
//   - the main agent's `subagent` tool calls (pi's tool events): each worker's
//     task, and live progress of foreground workers (details.progress[]:
//     current tool, tokens, model, session file);
//   - pi-subagents' `status` RPC: background runs and their children
//     (asyncSnapshot: state, current tool, counts, model);
//   - pi-subagents' `cost` RPC: per-child cost and the session file of
//     background children (asked for on changes, never on a timer);
//   - each worker's own pi session file (SessionLog): its steps, live usage and
//     cost, the tool it runs now with its arguments;
//   - a background workflow's `status.json` in its async run directory (named
//     by the launch result): each lane's own run id and session file, which
//     the snapshot leaves out (it names a lane by its workflow key).
//
// Remote controls (steer, stop) are pi-subagents' own RPC methods; Tau only
// asks, pi-subagents does the work.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, isAbsolute, join, sep } from "node:path";
import { stripControl } from "../core/text.ts";
import { SessionLog } from "./session-log.ts";
import type { CallResult } from "./subagents.ts";

export type WorkerState = "queued" | "running" | "paused" | "done" | "failed" | "stopped";

export interface Worker {
	/** Stable within the session: "fg:<toolCallId>:<index>" or "bg:<runId>:<index>". */
	readonly key: string;
	readonly agent: string;
	readonly task?: string;
	readonly state: WorkerState;
	readonly provider?: string;
	readonly model?: string;
	readonly effort?: string;
	readonly startedAt?: number;
	readonly endedAt?: number;
	readonly input?: number;
	readonly output?: number;
	readonly cacheRead?: number;
	readonly cacheWrite?: number;
	readonly cost?: number;
	readonly turns?: number;
	readonly tools?: number;
	/** Tokens in its context now, and how many its model holds. */
	readonly contextTokens?: number;
	readonly contextWindow?: number;
	/** The tool it is running now, and on what (a file, a command). */
	readonly now?: { readonly tool: string; readonly target?: string };
	readonly sessionFile?: string;
	/** Started in the background (async): steer and stop work on it. */
	readonly background: boolean;
	/** What remote controls address: the run, and the child within it. */
	readonly runId?: string;
	readonly index?: number;
	readonly childId?: string;
}

export interface FleetDeps {
	call(method: string, params: Record<string, unknown>): Promise<CallResult>;
	onChange(): void;
	now(): number;
	/** The main session's file; background children's session files live in a folder beside it. */
	parentSessionFile(): string | undefined;
	contextWindow(provider: string, model: string): number | undefined;
}

/** Running or waiting to run. Paused counts as finished: pi-subagents seals it (it can be resumed later). */
export const isLive = (w: { readonly state: WorkerState }) => w.state === "running" || w.state === "queued";

/** Finished workers kept for the inspector, most recent first. */
const KEEP_FINISHED = 30;
/** Cost is asked for at most this often (it walks run artifacts). */
const COST_EVERY_MS = 3_000;
/** A workflow's status.json is read at most this often while a lane still misses its session file. */
const LANE_READ_EVERY_MS = 3_000;

interface Launch {
	readonly tasks: ReadonlyArray<{ readonly agent?: string; readonly task?: string }>;
	readonly at: number;
}

interface Child {
	key: string;
	agent: string;
	task?: string;
	state: WorkerState;
	background: boolean;
	runId?: string;
	index?: number;
	childId?: string;
	provider?: string;
	model?: string;
	effort?: string;
	startedAt?: number;
	endedAt?: number;
	input?: number;
	output?: number;
	cacheRead?: number;
	cacheWrite?: number;
	cost?: number;
	turns?: number;
	tools?: number;
	contextTokens?: number;
	tool?: string;
	target?: string;
	sessionFile?: string;
	/** A workflow lane's own run id (its cost row and session folder are under it). */
	laneRunId?: string;
}

/** One lane of a background run, as its status.json records it. */
interface LaneStep {
	readonly runId?: string;
	readonly workflowKey?: string;
	readonly sessionFile?: string;
}

export class Fleet {
	private readonly deps: FleetDeps;
	private readonly launches = new Map<string, Launch>(); // by the subagent tool call
	private readonly asyncLaunch = new Map<string, Launch>(); // by background run id
	private readonly children = new Map<string, Child>();
	private readonly logs = new Map<string, SessionLog>(); // by session file
	private readonly finalRead = new Set<string>();
	private costAt = 0;
	private costTimer: ReturnType<typeof setTimeout> | undefined;
	private costRows: CostRow[] = [];
	private costJson = "";
	private cached: readonly Worker[] | undefined;
	private disposed = false;
	/** Background children whose conventional session file was not there, and when to look again. */
	private readonly missing = new Map<string, number>();
	/** Background runs' async directories, from their launch results (by run id). */
	private readonly asyncDirs = new Map<string, string>();
	/** The lanes last read from each run's status.json, and when. */
	private readonly laneReads = new Map<string, { at: number; steps: readonly LaneStep[] }>();

	constructor(deps: FleetDeps) {
		this.deps = deps;
	}

	dispose(): void {
		this.disposed = true;
		if (this.costTimer) clearTimeout(this.costTimer);
	}

	// ---- inputs ----

	/** The main agent called `subagent`: remember the tasks it gave. */
	toolStart(toolCallId: string, args: unknown): void {
		const tasks = launchTasks(args);
		if (!tasks) return;
		this.launches.set(toolCallId, { tasks, at: this.deps.now() });
	}

	/** Live progress of a foreground run. */
	toolUpdate(toolCallId: string, partialResult: unknown): void {
		if (!this.launches.has(toolCallId)) return; // a management call (status, steer, …)
		const details = detailsOf(partialResult);
		if (!details) return;
		if (this.foreground(toolCallId, details)) this.changed();
	}

	/** The call ended: a foreground run finished, or a background run was launched. */
	toolEnd(toolCallId: string, result: unknown, isError: boolean): void {
		const launch = this.launches.get(toolCallId);
		if (!launch) return;
		const details = detailsOf(result);
		if (details && typeof details.asyncId === "string") {
			this.asyncLaunch.set(details.asyncId, launch);
			// Only a directory named after the run: nothing else is ever read from it.
			const dir = str(details.asyncDir);
			if (dir && isAbsolute(dir) && basename(dir) === details.asyncId) this.asyncDirs.set(details.asyncId, dir);
			this.launches.delete(toolCallId);
			this.askCost();
			return;
		}
		if (details) this.foreground(toolCallId, details, isError ? "failed" : undefined);
		// The call is over: anything of it still running (aborted with Esc, no details, a row
		// missing from the results) has ended too.
		const now = this.deps.now();
		for (const [key, child] of this.children) {
			if (key.startsWith(`fg:${toolCallId}:`) && !isTerminal(child.state)) {
				this.children.set(key, { ...child, state: isError ? "stopped" : "done", endedAt: now, tool: undefined, target: undefined });
			}
		}
		this.launches.delete(toolCallId);
		this.askCost();
		this.changed();
	}

	/** A pi-subagents `status` reply. */
	status(data: unknown): void {
		const snapshot = (data as { asyncSnapshot?: { runs?: unknown } } | undefined)?.asyncSnapshot;
		const present = Array.isArray(snapshot?.runs); // absent ≠ empty: only a present list can say a run is gone
		const runs = present ? (snapshot!.runs as RunNode[]) : [];
		let changed = false;
		const seen = new Set<string>();
		for (const run of runs) {
			if (typeof run?.id !== "string") continue;
			const runId = run.id;
			const leaves = leavesOf(run);
			leaves.forEach((node, i) => {
				const index = leaves.length > 1 || node !== run ? i : undefined;
				const key = `bg:${runId}:${index ?? 0}`;
				seen.add(key);
				const launch = this.asyncLaunch.get(runId);
				const given = launch?.tasks[index ?? 0];
				const prev = this.children.get(key);
				const model = splitModel(node.model ?? run.model);
				const next: Child = {
					...prev,
					key,
					agent: str(node.agent) ?? given?.agent ?? str(node.label) ?? str(run.label) ?? "agent",
					task: prev?.task ?? given?.task,
					state: stateOf(node.state),
					background: true,
					runId,
					index,
					childId: node === run ? undefined : str(node.id),
					...(model.provider ? { provider: model.provider } : {}),
					...(model.model ? { model: model.model } : {}),
					effort: str(node.thinking) ?? model.effort ?? prev?.effort,
					startedAt: num(node.startedAt) ?? num(run.startedAt) ?? prev?.startedAt,
					endedAt: num(node.endedAt) ?? (isTerminal(stateOf(node.state)) ? (num(run.endedAt) ?? prev?.endedAt) : undefined),
					tools: num(node.activity?.toolCount) ?? prev?.tools,
					turns: num(node.activity?.turnCount) ?? prev?.turns,
					tool: str(node.activity?.currentTool),
				};
				if (!sameChild(prev, next)) changed = true;
				this.children.set(key, next);
			});
		}
		// A run the snapshot no longer lists has ended (its outcome is in the cost report and its log).
		if (present) {
			for (const [key, child] of this.children) {
				if (child.background && !seen.has(key) && !isTerminal(child.state)) {
					this.children.set(key, { ...child, state: "done", endedAt: child.endedAt ?? this.deps.now(), tool: undefined, target: undefined });
					changed = true;
				}
			}
		}
		if (this.fillFromFleetEntries(data)) changed = true;
		if (changed) this.changed();
	}

	/** A pi-subagents change event: a run finished, so its cost and session file are known now. */
	event(name: string): void {
		if (name.includes("complete") || name.includes("terminal") || name.includes("started")) this.askCost();
	}

	// ---- outputs ----

	/** Live workers first (oldest first), then finished ones (most recent first). */
	workers(): readonly Worker[] {
		if (this.cached) return this.cached;
		const all = [...this.children.values()].map((c) => this.toWorker(c));
		const live = all.filter(isLive).sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0));
		const finished = all.filter((w) => !isLive(w)).sort((a, b) => (b.endedAt ?? b.startedAt ?? 0) - (a.endedAt ?? a.startedAt ?? 0));
		for (const old of finished.slice(KEEP_FINISHED)) this.forget(old);
		this.cached = [...live, ...finished.slice(0, KEEP_FINISHED)];
		return this.cached;
	}

	/** Drops a finished worker that fell off the list, with its log and launch. */
	private forget(w: Worker): void {
		this.children.delete(w.key);
		this.missing.delete(w.key);
		if (w.sessionFile) this.logs.delete(w.sessionFile);
		if (w.runId) {
			this.asyncLaunch.delete(w.runId);
			this.asyncDirs.delete(w.runId);
			this.laneReads.delete(w.runId);
		}
	}

	/** The session log of a worker, read up to now; undefined when its session file is unknown. */
	log(worker: Worker): SessionLog | undefined {
		const path = worker.sessionFile;
		if (!path) return undefined;
		let log = this.logs.get(path);
		if (!log) {
			log = new SessionLog(path);
			this.logs.set(path, log);
			if (log.read()) this.cached = undefined; // pollLogs() keeps live ones current after this
		}
		return log;
	}

	/** Reads every live worker's session file; true when any changed (call once a second while some run). */
	pollLogs(): boolean {
		let changed = false;
		for (const child of this.children.values()) {
			const path = this.sessionFileOf(child);
			if (!path) continue;
			let log = this.logs.get(path);
			if (isTerminal(child.state)) {
				// One last read after it ended, so its final turns are counted; then it is left alone.
				if (!log || this.finalRead.has(path)) continue;
				this.finalRead.add(path);
			}
			if (!log) {
				log = new SessionLog(path);
				this.logs.set(path, log);
			}
			if (log.read()) changed = true;
		}
		if (changed) this.changed();
		return changed;
	}

	// ---- remote controls ----

	/** Sends a message into a running worker. `mode`: deliver now (steer) or when it would finish (follow_up). */
	async steer(worker: Worker, message: string, mode: "steer" | "follow_up"): Promise<CallResult> {
		if (!worker.runId) return { ok: false, error: "this worker has no run id yet" };
		return this.deps.call("steer", { id: worker.runId, ...(worker.index !== undefined ? { index: worker.index } : {}), message, mode });
	}

	/** Stops a background worker (its run, or just this child); interrupts a foreground one. */
	async stop(worker: Worker): Promise<CallResult> {
		if (!worker.runId) return { ok: false, error: "this worker has no run id yet" };
		if (!worker.background) return this.deps.call("interrupt", { id: worker.runId });
		return this.deps.call("stop", { id: worker.runId, ...(worker.childId ? { childId: worker.childId } : {}) });
	}

	// ---- inside ----

	private changed(): void {
		this.cached = undefined;
		if (!this.disposed) this.deps.onChange();
	}

	/** Folds a foreground run's details (progress while it runs, results at the end) into its children. */
	private foreground(toolCallId: string, details: Details, failed?: "failed"): boolean {
		const launch = this.launches.get(toolCallId);
		const runId = str(details.runId);
		const rows = new Map<number, Partial<ProgressRow & ResultRow>>();
		for (const p of Array.isArray(details.progress) ? details.progress : []) if (typeof p?.index === "number") rows.set(p.index, { ...p });
		for (const r of Array.isArray(details.results) ? details.results : []) {
			if (typeof r?.index !== "number") continue;
			rows.set(r.index, { ...(r.progress ?? {}), ...rows.get(r.index), ...r, result: true } as Partial<ProgressRow & ResultRow>);
		}
		let changed = false;
		for (const [index, row] of rows) {
			const key = `fg:${toolCallId}:${index}`;
			const prev = this.children.get(key);
			const model = splitModel(row.model);
			const state: WorkerState = row.result
				? row.stopped || row.interrupted
					? "stopped"
					: row.exitCode === 0 && !row.error
						? "done"
						: "failed"
				: (failed ?? progressState(row.status));
			const usage = row.usage;
			const now = this.deps.now();
			const next: Child = {
				...prev,
				key,
				agent: str(row.agent) ?? launch?.tasks[index]?.agent ?? prev?.agent ?? "agent",
				task: str(row.task) ?? launch?.tasks[index]?.task ?? prev?.task,
				state,
				background: false,
				runId: str(row.runId) ?? runId ?? prev?.runId,
				index,
				...(model.provider ? { provider: model.provider } : {}),
				...(model.model ? { model: model.model } : {}),
				effort: str(row.thinking) ?? model.effort ?? prev?.effort,
				startedAt: prev?.startedAt ?? (num(row.durationMs) !== undefined ? now - num(row.durationMs)! : (launch?.at ?? now)),
				endedAt: isTerminal(state) ? (prev?.endedAt ?? now) : undefined,
				input: num(usage?.input) ?? num(row.inputTokens) ?? prev?.input,
				output: num(usage?.output) ?? num(row.outputTokens) ?? prev?.output,
				cacheRead: num(usage?.cacheRead) ?? num(row.cacheRead) ?? prev?.cacheRead,
				cacheWrite: num(usage?.cacheWrite) ?? num(row.cacheWrite) ?? prev?.cacheWrite,
				cost: num(usage?.cost) ?? prev?.cost,
				turns: num(usage?.turns) ?? num(row.turnCount) ?? prev?.turns,
				tools: num(row.toolCount) ?? prev?.tools,
				contextTokens: num(row.window) ?? prev?.contextTokens,
				tool: isTerminal(state) ? undefined : str(row.currentTool),
				target: isTerminal(state) ? undefined : (str(row.currentPath) ?? str(row.currentToolArgs)),
				sessionFile: str(row.sessionFile) ?? prev?.sessionFile,
			};
			if (!sameChild(prev, next)) changed = true;
			this.children.set(key, next);
		}
		return changed;
	}

	/** Background tokens while running: pi-subagents' fleet entries, each matched once to the closest start. */
	private fillFromFleetEntries(data: unknown): boolean {
		const entries = (data as { fleet?: { entries?: unknown } } | undefined)?.fleet?.entries;
		if (!Array.isArray(entries)) return false;
		const free = (entries as FleetEntry[]).filter((e) => e && typeof e.startedAt === "number" && e.tokens);
		let changed = false;
		for (const [key, child] of this.children) {
			if (!child.background || isTerminal(child.state) || child.startedAt === undefined) continue;
			let best = -1;
			for (let i = 0; i < free.length; i++) {
				const e = free[i]!;
				if (str(e.agent) !== child.agent) continue;
				const d = Math.abs((e.startedAt as number) - child.startedAt);
				if (d < 5_000 && (best < 0 || d < Math.abs((free[best]!.startedAt as number) - child.startedAt))) best = i;
			}
			if (best < 0) continue;
			const [entry] = free.splice(best, 1);
			const next = { ...child, input: num(entry!.tokens!.input) ?? child.input, output: num(entry!.tokens!.output) ?? child.output, contextTokens: num(entry!.tokens!.window) ?? child.contextTokens };
			if (!sameChild(child, next)) {
				this.children.set(key, next);
				changed = true;
			}
		}
		return changed;
	}

	private askCost(): void {
		if (this.costTimer) return;
		const wait = Math.max(0, this.costAt + COST_EVERY_MS - this.deps.now());
		this.costTimer = setTimeout(() => {
			this.costTimer = undefined;
			this.costAt = this.deps.now();
			void this.deps.call("cost", {}).then((reply) => {
				if (this.disposed || !reply.ok) return;
				const children = (reply.data as { children?: unknown } | undefined)?.children;
				if (!Array.isArray(children)) return;
				const json = JSON.stringify(children);
				if (json === this.costJson) return;
				this.costJson = json;
				this.costRows = children as CostRow[];
				this.changed();
			});
		}, wait);
		this.costTimer.unref?.();
	}

	/** pi-subagents' cost row for a child: same run, same agent, in order. */
	private costOf(child: Child): CostRow | undefined {
		if (!child.runId) return undefined;
		// A workflow lane's row carries the lane's own run id.
		const laneRunId = child.laneRunId ?? (child.laneRunId = this.laneOf(child)?.runId);
		if (laneRunId) {
			const own = this.costRows.find((r) => r?.runId === laneRunId && (r.agent === undefined || r.agent === child.agent));
			if (own) return own;
		}
		const rows = this.costRows.filter((r) => r?.runId === child.runId && (r.agent === undefined || r.agent === child.agent));
		return rows.length <= 1 ? rows[0] : rows[child.index ?? 0];
	}

	private sessionFileOf(child: Child): string | undefined {
		if (child.sessionFile) return child.sessionFile;
		const fromCost = str(this.costOf(child)?.sessionFile);
		if (fromCost) return (child.sessionFile = fromCost);
		if (!child.background || !child.runId) return undefined;
		const lane = this.laneOf(child);
		if (lane?.runId) child.laneRunId = lane.runId;
		if (lane?.sessionFile) return (child.sessionFile = lane.sessionFile);
		// Not a documented path: pi-subagents (0.90) writes a background child's session
		// to "<main session file without .jsonl>/<run id>/run-<index>/session.jsonl".
		// Used only until the cost report names the file, and only inside that folder.
		const parent = this.deps.parentSessionFile();
		if (!parent?.endsWith(".jsonl")) return undefined;
		if (!/^[\w.-]+$/.test(child.runId) || /^\.+$/.test(child.runId)) return undefined;
		const retryAt = this.missing.get(child.key);
		if (retryAt !== undefined && this.deps.now() < retryAt) return undefined;
		const base = parent.slice(0, -".jsonl".length);
		const guess = join(base, child.runId, `run-${child.index ?? 0}`, "session.jsonl");
		try {
			if (!existsSync(guess) || !realpathSync(guess).startsWith(realpathSync(base) + sep)) throw new Error("not there");
		} catch {
			this.missing.set(child.key, this.deps.now() + 5_000); // look again in a while, not every frame
			return undefined;
		}
		this.missing.delete(child.key);
		return (child.sessionFile = guess);
	}

	/** A background lane's record in its run's status.json; undefined when the run has none or it does not list the lane. */
	private laneOf(child: Child): LaneStep | undefined {
		if (!child.background || !child.runId || !child.childId) return undefined;
		const dir = this.asyncDirs.get(child.runId);
		if (!dir) return undefined;
		const now = this.deps.now();
		let read = this.laneReads.get(child.runId);
		if (!read || (now - read.at >= LANE_READ_EVERY_MS && read.steps.some((s) => !s.sessionFile || !s.runId))) {
			read = { at: now, steps: readLanes(dir) ?? read?.steps ?? [] };
			this.laneReads.set(child.runId, read);
		}
		return read.steps.find((s) => s.workflowKey === child.childId) ?? read.steps.find((s) => s.runId === child.childId);
	}

	private toWorker(child: Child): Worker {
		const sessionFile = this.sessionFileOf(child);
		let log = sessionFile ? this.logs.get(sessionFile) : undefined;
		if (sessionFile && !log && !isTerminal(child.state)) {
			// A live worker's log is read when it shows up (its model, live cost, what it runs now) and
			// polled after. A finished one is read only when selected: its numbers come from the
			// results and the cost report.
			log = new SessionLog(sessionFile);
			this.logs.set(sessionFile, log);
			log.read();
		}
		const stats = log && log.version > 0 ? log.stats : undefined;
		const cost = this.costOf(child)?.usage;
		const current = log?.current;
		const provider = child.provider ?? stats?.provider;
		const model = child.model ?? stats?.model;
		const live = !isTerminal(child.state);
		// Live: the session log is the freshest source, then progress. Finished: pi-subagents' own
		// accounting (the cost report, the final results) wins over a log that may lag behind.
		const pick = (fromLog: number | undefined, fromCost: unknown, fromChild: number | undefined) =>
			live
				? fromLog !== undefined && fromLog > 0
					? fromLog
					: (num(fromCost) ?? fromChild)
				: (num(fromCost) ?? fromChild ?? (fromLog !== undefined && fromLog > 0 ? fromLog : undefined));
		return {
			key: child.key,
			agent: child.agent,
			task: child.task ?? stats?.task,
			state: child.state,
			...(provider ? { provider } : {}),
			...(model ? { model } : {}),
			...(child.effort ?? stats?.effort ? { effort: child.effort ?? stats?.effort } : {}),
			startedAt: child.startedAt ?? stats?.startedAt,
			endedAt: child.endedAt ?? (live ? undefined : stats?.lastAt),
			// "in" is new input: plain input plus what was written to the cache (reads are "cached").
			input: pick(stats ? stats.input + stats.cacheWrite : undefined, sum(cost?.input, cost?.cacheWrite), sumN(child.input, child.cacheWrite)),
			output: pick(stats?.output, cost?.output, child.output),
			cacheRead: pick(stats?.cacheRead, cost?.cacheRead, child.cacheRead),
			cacheWrite: pick(stats?.cacheWrite, cost?.cacheWrite, child.cacheWrite),
			cost: pick(stats?.cost, cost?.cost, child.cost),
			turns: pick(stats?.turns, cost?.turns, child.turns),
			tools: pick(stats?.tools, undefined, child.tools),
			contextTokens: pick(stats?.contextTokens, undefined, child.contextTokens),
			...(provider && model ? { contextWindow: this.deps.contextWindow(provider, model) } : {}),
			...(live && (current || child.tool)
				? { now: current ? { tool: current.name, target: targetOf(current.name, current.args) } : { tool: child.tool!, ...(child.target ? { target: child.target } : {}) } }
				: {}),
			...(sessionFile ? { sessionFile } : {}),
			background: child.background,
			...(child.runId ? { runId: child.runId } : {}),
			...(child.index !== undefined ? { index: child.index } : {}),
			...(child.childId ? { childId: child.childId } : {}),
		};
	}
}

// ---- shapes read from pi-subagents (only the fields used; everything optional) ----

interface Details {
	runId?: unknown;
	asyncId?: unknown;
	asyncDir?: unknown;
	progress?: ProgressRow[];
	results?: ResultRow[];
}
interface ProgressRow {
	index?: number;
	agent?: unknown;
	task?: unknown;
	status?: unknown;
	currentTool?: unknown;
	currentToolArgs?: unknown;
	currentPath?: unknown;
	toolCount?: unknown;
	turnCount?: unknown;
	model?: unknown;
	thinking?: unknown;
	inputTokens?: unknown;
	outputTokens?: unknown;
	cacheRead?: unknown;
	cacheWrite?: unknown;
	window?: unknown;
	durationMs?: unknown;
	sessionFile?: unknown;
	runId?: unknown;
}
interface ResultRow extends ProgressRow {
	result?: boolean;
	exitCode?: unknown;
	stopped?: unknown;
	interrupted?: unknown;
	error?: unknown;
	usage?: { input?: unknown; output?: unknown; cacheRead?: unknown; cacheWrite?: unknown; cost?: unknown; turns?: unknown };
	progress?: ProgressRow;
}
interface RunNode {
	id?: unknown;
	label?: unknown;
	state?: unknown;
	agent?: unknown;
	model?: unknown;
	thinking?: unknown;
	startedAt?: unknown;
	endedAt?: unknown;
	activity?: { currentTool?: unknown; toolCount?: unknown; turnCount?: unknown };
	children?: RunNode[];
}
interface FleetEntry {
	agent?: unknown;
	startedAt?: unknown;
	tokens?: { input?: unknown; output?: unknown; window?: unknown };
}
interface CostRow {
	runId?: unknown;
	agent?: unknown;
	sessionFile?: unknown;
	usage?: { input?: unknown; output?: unknown; cacheRead?: unknown; cacheWrite?: unknown; cost?: unknown; turns?: unknown };
}

// ---- helpers ----

/** A string from pi-subagents, without terminal control codes (a worker's text can carry them). */
const str = (v: unknown): string | undefined => {
	if (typeof v !== "string") return undefined;
	const text = stripControl(v).trim();
	return text ? text : undefined;
};
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const sum = (a: unknown, b: unknown): number | undefined => (num(a) === undefined && num(b) === undefined ? undefined : (num(a) ?? 0) + (num(b) ?? 0));
const sumN = (a: number | undefined, b: number | undefined): number | undefined => sum(a, b);
const isTerminal = (s: WorkerState) => s !== "running" && s !== "queued";

/** The lanes of a background run from its status.json; undefined when it cannot be read (yet). */
function readLanes(dir: string): LaneStep[] | undefined {
	try {
		const steps = (JSON.parse(readFileSync(join(dir, "status.json"), "utf8")) as { steps?: unknown }).steps;
		if (!Array.isArray(steps)) return undefined;
		return steps.map((raw) => {
			const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
			const file = str(s.sessionFile);
			return {
				...(str(s.runId) ? { runId: str(s.runId) } : {}),
				...(str(s.workflowKey) ? { workflowKey: str(s.workflowKey) } : {}),
				...(file && isAbsolute(file) && file.endsWith(".jsonl") ? { sessionFile: file } : {}),
			};
		});
	} catch {
		return undefined; // not written yet, or caught mid-write: read again later
	}
}

function detailsOf(result: unknown): Details | undefined {
	const details = (result as { details?: unknown } | undefined)?.details;
	return details && typeof details === "object" ? (details as Details) : undefined;
}

/** The tasks of a `subagent` launch; undefined for management calls (status, steer, …). */
export function launchTasks(args: unknown): Launch["tasks"] | undefined {
	if (!args || typeof args !== "object") return undefined;
	const a = args as Record<string, unknown>;
	if (a.action !== undefined) return undefined;
	const each = (list: unknown) => (Array.isArray(list) ? list.map((t) => ({ agent: str((t as Record<string, unknown>)?.agent), task: str((t as Record<string, unknown>)?.task) })) : undefined);
	return each(a.tasks) ?? each(a.chain) ?? (str(a.agent) ? [{ agent: str(a.agent), task: str(a.task) }] : []);
}

/** "anthropic-team/claude-sonnet-5-5:medium" → provider, model, effort. */
export function splitModel(raw: unknown): { provider?: string; model?: string; effort?: string } {
	const s = str(raw);
	if (!s) return {};
	const [path, effort] = s.split(":");
	const slash = path!.indexOf("/");
	return slash > 0
		? { provider: path!.slice(0, slash), model: path!.slice(slash + 1), ...(effort ? { effort } : {}) }
		: { model: path!, ...(effort ? { effort } : {}) };
}

function stateOf(raw: unknown): WorkerState {
	switch (raw) {
		case "queued":
		case "pending":
			return "queued";
		case "running":
			return "running";
		case "paused":
			return "paused";
		case "stopped":
			return "stopped";
		case "failed":
		case "rejected":
			return "failed";
		default:
			// "complete", and "partial": pi-subagents' name for any other end state. Never "running"
			// for a state we don't know, or a worker could stay live forever.
			return "done";
	}
}

function progressState(raw: unknown): WorkerState {
	if (raw === "pending") return "queued";
	if (raw === "completed") return "done";
	if (raw === "failed") return "failed";
	return "running"; // running, or detached (waiting on the supervisor, still alive)
}

/** The agents of a run: its leaf children, or the run itself when it has none. */
function leavesOf(node: RunNode): RunNode[] {
	const kids = Array.isArray(node.children) ? node.children.filter((c) => c && typeof c === "object") : [];
	return kids.length === 0 ? [node] : kids.flatMap(leavesOf);
}

function sameChild(a: Child | undefined, b: Child): boolean {
	if (!a) return false;
	for (const k of Object.keys(b) as Array<keyof Child>) if (a[k] !== b[k]) return false;
	return true;
}

/** What a tool works on, in a few words: a file, a command, a pattern. */
export function targetOf(tool: string, args: Readonly<Record<string, unknown>>): string | undefined {
	const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
	if (tool === "bash") return s(args.command)?.split("\n")[0]?.replace(/^cd \S+ && /, "");
	return s(args.path) ?? s(args.file_path) ?? s(args.pattern) ?? s(args.query) ?? s(args.url) ?? s(args.command);
}
