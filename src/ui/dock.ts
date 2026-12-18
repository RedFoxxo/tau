// Dock: everything that comes and goes lives above the editor box, so the box
// never moves. It renders nothing when there is nothing to show; otherwise one
// line per section with a blank line above (away from the chat) and below
// (away from the box).
//
//   …conversation…
//
//     todos    ━━━━━━━━━━━━━━━━━━━━━━━━━━━━── 11/13
//              ● Agents in the dock
//              ○ Todos in the dock
//
//     running  npm test 0:41     ● RDA server :5099     ✓ build 12s
//              ⏵ subagent running…
//
//   ╭─ box ───────────────────────────────╮

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { DockSize, TauConfig } from "../core/config.ts";
import { formatClock, formatDuration } from "../core/format.ts";
import { oneLine } from "../core/text.ts";
import { isService, servicePort, type BgTask } from "../integrations/bgtasks.ts";
import { todoView, type Todo, type TodoView } from "../integrations/todos.ts";
import { todoBar } from "./bar.ts";
import { getKit, type Kit } from "./design.ts";

export interface DockDeps {
	readonly config: () => TauConfig;
	/** Other extensions' status texts (pi's footer data), or none before the footer exists. */
	readonly statuses: () => ReadonlyMap<string, string> | undefined;
	/** Background tasks from pi-background-tasks, or undefined when it is not connected. */
	readonly tasks: () => readonly BgTask[] | undefined;
	/** rpiv-todo's current list, or undefined when there is none. */
	readonly todos: () => readonly Todo[] | undefined;
	/** When the list became all done (Date.now()), 0 if it was already done when restored. Without it the dock times from when it first sees the list done. */
	readonly todosDoneAt?: () => number | undefined;
	/** Running subagents (Tau's fleet, or pi-subagents' fleet entries), or undefined when it is not connected. */
	readonly agents?: () => readonly DockAgent[] | undefined;
	/** Wall clock (Date.now). */
	readonly now: () => number;
}

/** A running subagent, as the dock shows it. */
export interface DockAgent {
	readonly key: string;
	readonly agent: string;
	/** The job the main agent gave it. */
	readonly task?: string;
	readonly model?: string;
	readonly startedAt?: number;
	readonly tokens?: number;
	/** The tool it is running now, and on what. */
	readonly now?: { readonly tool: string; readonly target?: string };
	readonly state?: "queued" | "running" | "paused";
}

/** Statuses Tau already shows itself: timestamp-pi's cache countdown. */
const CACHE_DUPLICATES = new Set(["cache-timestamp-pi"]);
/** pi-background-tasks' own footer text, replaced by the tasks section. */
const TASK_DUPLICATES = new Set(["background-tasks"]);
/** A finished job (or a crashed service) shows its result this long. */
export const FINISHED_VISIBLE_MS = 60_000;
/** A list with every todo done shows "all done" this long, then leaves the dock. */
export const TODOS_DONE_VISIBLE_MS = 60_000;
const MAX_FINISHED = 3;
const INDENT = "  ";
const ITEM_GAP = "     ";

export class TauDock {
	private cacheKey = "";
	private cached: string[] = [];
	/** The finished list (by its key) and when the dock first saw it finished. */
	private doneKey = "";
	private doneAt = 0;
	private readonly theme: Theme;
	private readonly deps: DockDeps;

	constructor(theme: Theme, deps: DockDeps) {
		this.theme = theme;
		this.deps = deps;
	}

	render(width: number): string[] {
		const config = this.deps.config();
		const tasks = this.deps.tasks();
		const now = this.deps.now();
		const shown = tasks ? dockTasks(tasks, now) : [];
		const hidden = new Set([...(config.footer.cacheTimer ? CACHE_DUPLICATES : []), ...(tasks ? TASK_DUPLICATES : [])]);
		const items = config.footer.statuses ? dockItems(this.deps.statuses(), hidden) : [];
		// Running tasks tick once a second; the key changes only when what is visible does.
		const taskKey = shown.map((t) => `${t.id}:${t.status}:${t.status === "running" ? Math.floor((now - t.startTime) / 1_000) : ""}`).join(",");
		const todos = this.deps.todos();
		const todoKey = todos ? todos.map((t) => `${t.id}${t.status}${t.subject}`).join("\u0002") : "";
		const size = config.dockSize;
		const view = todos ? todoView(todos, size === "full" ? Number.POSITIVE_INFINITY : 3) : undefined;
		const todosShown = view !== undefined && this.todosStillShown(view, todoKey, now);
		const agents = this.deps.agents?.() ?? [];
		// Running agents tick once a second like tasks; their spinners turn at the footer's pace.
		const frame = agents.length > 0 && size !== "compact" ? Math.floor(now / SPIN_MS) : -1;
		const agentKey = agents.map((a) => `${a.key}:${a.task ?? ""}:${a.model ?? ""}:${a.state ?? ""}:${a.now?.tool ?? ""}:${a.now?.target ?? ""}:${a.tokens ?? ""}:${a.startedAt !== undefined ? Math.floor((now - a.startedAt) / 1_000) : ""}`).join(",") + `|${frame}`;
		const key = `${width}|${size}|${config.preset}|${config.icons}|${items.join("\u0001")}|${taskKey}|${todoKey}|${todosShown}|${agentKey}`;
		if (key === this.cacheKey) return this.cached;
		this.cacheKey = key;

		const kit = getKit(this.theme, config.preset, config.icons);
		const label = (name: string) => kit.paint.dim(name.padEnd(LABEL_WIDTH));
		const blocks: string[][] = [];
		if (view && todosShown) blocks.push(todoLines(kit, view, width, label, size, agents.length));
		if (agents.length > 0) blocks.push(agentLines(kit, agents, now, width, label, size, frame));
		const lines: string[] = [];
		if (shown.length > 0) {
			const row = shown.map((t) => taskItem(kit, t, now)).join(ITEM_GAP);
			lines.push(fit(`${INDENT}${label("running")}${row}`, width));
		}
		if (size === "compact" && items.length > 0) lines.push(fit(`${INDENT}${" ".repeat(LABEL_WIDTH)}${items.join(kit.paint.dim(" · "))}`, width));
		else for (const text of items) lines.push(fit(`${INDENT}${" ".repeat(LABEL_WIDTH)}${text}`, width));
		if (lines.length > 0) blocks.push(lines);
		// A blank line between blocks and below the dock; none above it, pi already leaves one.
		this.cached = blocks.length > 0 ? [...blocks.flatMap((b, i) => (i > 0 ? ["", ...b] : b)), ""] : [];
		return this.cached;
	}

	invalidate(): void {
		this.cacheKey = "";
	}

	/** Open lists always show; a finished one for TODOS_DONE_VISIBLE_MS after it was finished. */
	private todosStillShown(view: TodoView, todoKey: string, now: number): boolean {
		if (view.done < view.total) return true;
		const doneAt = this.deps.todosDoneAt?.();
		if (doneAt !== undefined) return now - doneAt < TODOS_DONE_VISIBLE_MS;
		if (todoKey !== this.doneKey) {
			this.doneKey = todoKey;
			this.doneAt = now;
		}
		return now - this.doneAt < TODOS_DONE_VISIBLE_MS;
	}
}

const LABEL_WIDTH = 9;
const MAX_AGENTS = 4;

/**
 *   agents   🤖 worker   Add the ms365 confirm list…   ⠋ reading confirm-tools.json   sonnet-5-5   0:32   2k
 *            🤖 worker   Wire pounce tools into omp…   ⠋ running cargo test           sonnet-5-5   0:32   3k
 *
 * One line per agent, in columns. When the line gets short, tokens go first,
 * then the model, then the task; the name, what it does now and its time stay.
 */
function agentLines(kit: Kit, agents: readonly DockAgent[], now: number, width: number, label: (name: string) => string, size: DockSize, frame: number): string[] {
	const { paint, icons, gap } = kit;
	const pad = INDENT + " ".repeat(LABEL_WIDTH);
	if (size === "compact") {
		// agents   🤖 6 · scout 0:10 · worker 0:20 · scout 0:30 …
		const each = agents.map((a) => `${paint.muted(oneLine(a.agent))}${a.startedAt !== undefined ? ` ${paint.dim(formatClock(Math.max(0, now - a.startedAt)))}` : ""}`);
		return [withHint(kit, fit(`${INDENT}${label("agents")}${paint.secondary(icons.agent)}${gap(icons.agent)}${paint.muted(String(agents.length))}${paint.dim(" · ")}${each.join(paint.dim(" · "))}`, width), width)];
	}
	const max = size === "full" ? agents.length : MAX_AGENTS;
	const shown = agents.slice(0, max);
	const spin = (kit.iconSet === "ascii" ? ["-", "\\", "|", "/"] : SPIN)[Math.max(0, frame) % (kit.iconSet === "ascii" ? 4 : SPIN.length)]!;
	// The hint takes room from every row only on wide screens, so the columns stay aligned.
	const hint = width >= 130 ? INSPECT_HINT.length + 3 : 0;
	const room = width - hint;
	const head = (i: number) => `${i === 0 ? `${INDENT}${label("agents")}` : pad}${paint.secondary(icons.agent)}${gap(icons.agent)}`;
	const nameW = Math.max(...shown.map((a) => visibleWidth(a.agent)));
	const modelW = Math.min(16, Math.max(0, ...shown.map((a) => visibleWidth(a.model ?? ""))));
	const tokens = shown.map((a) => (a.tokens !== undefined ? compactTokens(a.tokens) : ""));
	const tokW = Math.max(0, ...tokens.map((t) => t.length));
	const fixed = visibleWidth(head(0)) + nameW + 2 + TIME_W;
	let showTokens = tokW > 0;
	let showModel = modelW > 0;
	let showTask = shown.some((a) => a.task);
	const need = () => fixed + 2 + NOW_MIN + (showTask ? 2 + TASK_MIN : 0) + (showModel ? 2 + modelW : 0) + (showTokens ? 2 + tokW : 0);
	if (need() > room) showTokens = false;
	if (need() > room) showModel = false;
	if (need() > room) showTask = false;
	const flex = room - fixed - 2 - (showTask ? 2 : 0) - (showModel ? 2 + modelW : 0) - (showTokens ? 2 + tokW : 0);
	const taskW = showTask ? Math.max(TASK_MIN, Math.floor(flex * 0.5)) : 0;
	const nowW = Math.max(4, flex - taskW);
	const lines = shown.map((a, i) => {
		const cells = [
			`${head(i)}${padTo(paint.muted(oneLine(a.agent)), nameW)}`,
			showTask ? padTo(paint.dim(clip(oneLine(a.task ?? ""), taskW)), taskW) : undefined,
			padTo(activity(kit, a, spin, nowW), nowW),
			showModel ? padTo(paint.dim(clip(oneLine(a.model ?? ""), modelW)), modelW) : undefined,
			padTo(paint.muted(a.startedAt !== undefined ? formatClock(Math.max(0, now - a.startedAt)) : ""), TIME_W, true),
			showTokens ? padTo(paint.dim(tokens[i]!), tokW, true) : undefined,
		];
		return fit(cells.filter((c) => c !== undefined).join("  "), room);
	});
	if (agents.length > max) lines.push(`${pad}${paint.dim(`+${agents.length - max} more`)}`);
	if (hint > 0) lines[0] = `${lines[0]}${" ".repeat(Math.max(3, width - visibleWidth(lines[0]!) - INSPECT_HINT.length))}${paint.dim(INSPECT_HINT)}`;
	return lines;
}

const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const SPIN_MS = 80;
const TIME_W = 5;
const NOW_MIN = 22;
const TASK_MIN = 16;
const VERBS: Record<string, string> = { bash: "running", read: "reading", edit: "editing", write: "writing", grep: "searching", find: "finding", ls: "listing" };

/** "⠋ reading confirm-tools.json", "⠋ thinking…", "queued". */
function activity(kit: Kit, a: DockAgent, spin: string, width: number): string {
	const { paint } = kit;
	if (a.state === "queued") return paint.dim("queued");
	if (a.state === "paused") return paint.warning("paused");
	if (!a.now) return paint.dim(`${spin} thinking…`);
	const verb = VERBS[a.now.tool] ?? oneLine(a.now.tool);
	const target = a.now.target ? oneLine(a.now.target.replace(/^cd \S+ && /, "")) : "";
	const what = target.includes("/") && a.now.tool !== "bash" ? (target.split("/").pop() ?? target) : target;
	return `${paint.accent(spin)} ${paint.muted(verb)}${what ? ` ${paint.text(clip(what, Math.max(1, width - visibleWidth(verb) - 3)))}` : ""}`;
}

function clip(text: string, width: number): string {
	return visibleWidth(text) > width ? truncateToWidth(text, width, "…") : text;
}

function padTo(text: string, width: number, right = false): string {
	const pad = " ".repeat(Math.max(0, width - visibleWidth(text)));
	return right ? pad + text : text + pad;
}

const INSPECT_HINT = "alt+a inspect";

/** "alt+a inspect" at the right edge of the agents line, when there is room for it. */
function withHint(kit: Kit, line: string, width: number): string {
	const room = width - visibleWidth(line) - INSPECT_HINT.length;
	return room >= 2 ? `${line}${" ".repeat(room)}${kit.paint.dim(INSPECT_HINT)}` : line;
}

function compactTokens(n: number): string {
	return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${Math.round(n / 1_000)}k` : String(n);
}
const TODO_BAR = 20;

const ALL_HINT = "alt+v all";

/**
 * normal:
 *   todos    ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━── 11/13 · 1 active
 *            ● Agents in the dock, recap
 *            ○ Todos in the dock
 *            +2 more · 11 done                         alt+v all
 *
 * full: the finished todos on one line (✓ 13 done), then every open one in
 * list order (● in progress, ○ pending).
 * An open list with nothing in progress says so on its first line ("· nothing
 * in progress", or "· waiting on 6 agents"), so a list of ○ never looks stuck.
 */
function todoLines(kit: Kit, view: TodoView, width: number, label: (name: string) => string, size: DockSize, agents: number): string[] {
	const { paint, icons, gap } = kit;
	const pad = INDENT + " ".repeat(LABEL_WIDTH);
	const bar = todoBar(kit, { done: view.done, active: view.active.length, total: view.total }, TODO_BAR);
	const head = `${INDENT}${label("todos")}${bar.styled} ${paint.muted(`${view.done}/${view.total}`)}`;
	if (view.done === view.total) return [`${fit(head, width)} ${paint.success(icons.done)} ${paint.dim("all done")}`];
	const idle = paint.dim(` · ${view.active.length > 0 ? `${view.active.length} active` : agents > 0 ? `waiting on ${agents} agent${agents === 1 ? "" : "s"}` : "nothing in progress"}`);
	const active = (t: Todo) => `${paint.accent(icons.todoActive)}${gap(icons.todoActive)}${paint.muted(oneLine(t.subject))}`;
	const pending = (t: Todo) => `${paint.dim(icons.todoPending)}${gap(icons.todoPending)}${paint.muted(oneLine(t.subject))}`;
	if (size === "compact") {
		// todos    ━━━━━── 3/9 · ● What is in progress     (or · nothing in progress · ○ Next up)
		const now = view.active[0];
		const next = now ? undefined : view.next[0];
		const item = now ? active(now) : next ? pending(next) : "";
		return [fit(`${head}${idle}${item ? `${paint.dim(" · ")}${item}` : ""}`, width)];
	}
	const lines = [fit(`${head}${idle}`, width)];
	if (size === "full") {
		if (view.done > 0) lines.push(fit(`${pad}${paint.dim(icons.done)}${gap(icons.done)}${paint.dim(`${view.done} done`)}`, width));
		for (const t of view.all) if (t.status !== "completed") lines.push(fit(`${pad}${t.status === "in_progress" ? active(t) : pending(t)}`, width));
		return lines;
	}
	for (const t of view.active) lines.push(fit(`${pad}${active(t)}`, width));
	for (const t of view.next) lines.push(fit(`${pad}${pending(t)}`, width));
	const hidden = [view.more > 0 ? `+${view.more} more` : "", view.done > 0 ? `${view.done} done` : ""].filter(Boolean).join(" · ");
	if (hidden) {
		const line = `${pad}${paint.dim(hidden)}`;
		const room = width - visibleWidth(line) - ALL_HINT.length;
		lines.push(room >= 3 ? `${line}${" ".repeat(room)}${paint.dim(ALL_HINT)}` : fit(line, width));
	}
	return lines;
}

function fit(line: string, width: number): string {
	return visibleWidth(line) > width ? truncateToWidth(line, width, "…") : line;
}

/**
 * Running work first (oldest first), then up to three recent results (newest
 * first). Anything stopped on purpose leaves at once; a service that ended
 * shows only when it crashed.
 */
export function dockTasks(tasks: readonly BgTask[], now: number): BgTask[] {
	const running = tasks.filter((t) => t.status === "running").sort((a, b) => a.startTime - b.startTime);
	const worthShowing = (t: BgTask) => t.status !== "killed" && (!isService(t) || t.status === "failed" || (t.exitCode ?? 0) !== 0);
	const finished = tasks
		.filter((t) => t.status !== "running" && worthShowing(t) && !t.seen && t.endTime !== undefined && now - t.endTime < FINISHED_VISIBLE_MS)
		.sort((a, b) => (b.endTime ?? 0) - (a.endTime ?? 0))
		.slice(0, MAX_FINISHED);
	return [...running, ...finished];
}

/**  npm test 0:41 · ● RDA server :5099 · ✓ build 12s · ✗ lint exit 1 · 3s · ✗ api crashed · exit 1 */
function taskItem(kit: Kit, task: BgTask, now: number): string {
	const { icons, gap, paint } = kit;
	const name = shortName(task);
	const kindIcon = task.isAgent ? `${paint.dim(icons.agent)}${gap(icons.agent)}` : "";
	if (isService(task)) {
		if (task.status === "running") {
			const port = servicePort(task);
			const portText = port !== undefined && !name.includes(String(port)) ? ` ${paint.accent(`:${port}`)}` : "";
			return `${paint.success(icons.todoActive)}${gap(icons.todoActive)}${paint.muted(name)}${portText}`;
		}
		const exit = task.exitCode !== undefined && task.exitCode !== null ? ` · exit ${task.exitCode}` : "";
		return `${paint.error(icons.failed)}${gap(icons.failed)}${paint.text(name)} ${paint.error(`crashed${exit}`)}`;
	}
	switch (task.status) {
		case "running":
			return `${paint.accent(icons.running)}${gap(icons.running)}${kindIcon}${paint.muted(name)} ${paint.dim(formatClock(now - task.startTime))}`;
		case "completed":
			return `${paint.success(icons.done)}${gap(icons.done)}${kindIcon}${paint.muted(name)} ${paint.dim(took(task))}`;
		case "failed": {
			const exit = task.exitCode !== undefined && task.exitCode !== null ? `exit ${task.exitCode} · ` : "";
			return `${paint.error(icons.failed)}${gap(icons.failed)}${kindIcon}${paint.text(name)} ${paint.error(exit)}${paint.dim(took(task))}`;
		}
		case "killed":
			return `${paint.dim(icons.killed)}${gap(icons.killed)}${kindIcon}${paint.dim(`${name} stopped`)}`;
	}
}

function took(task: BgTask): string {
	return task.endTime !== undefined ? formatDuration(task.endTime - task.startTime) : "";
}

const NAME_MAX = 28;

/** The task's name, or the first words of its command. */
export function shortName(task: BgTask): string {
	const chars = [...oneLine(task.name ?? task.command)];
	return chars.length > NAME_MAX ? `${chars.slice(0, NAME_MAX - 1).join("")}…` : chars.join("");
}

/** Status texts worth showing, one per item, newlines flattened. */
export function dockItems(statuses: ReadonlyMap<string, string> | undefined, hide: ReadonlySet<string>): string[] {
	if (!statuses) return [];
	const out: string[] = [];
	for (const [key, text] of statuses) {
		if (hide.has(key)) continue;
		const clean = text.replace(/[\r\n]+/g, " ").trim();
		if (clean) out.push(clean);
	}
	return out;
}
