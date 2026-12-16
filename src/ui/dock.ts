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
import { isService, servicePort, type BgTask } from "../integrations/bgtasks.ts";
import type { RunningAgent } from "../integrations/subagents.ts";
import { todoView, type Todo, type TodoView } from "../integrations/todos.ts";
import { slimBar } from "./bar.ts";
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
	/** Running subagents from pi-subagents, or undefined when it is not connected. */
	readonly agents?: () => readonly RunningAgent[] | undefined;
	/** Wall clock (Date.now). */
	readonly now: () => number;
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
		// Running agents tick once a second like tasks.
		const agentKey = agents.map((a) => `${a.key}:${a.goal ?? ""}:${a.tokens ?? ""}:${a.startedAt !== undefined ? Math.floor((now - a.startedAt) / 1_000) : ""}`).join(",");
		const key = `${width}|${size}|${config.preset}|${config.icons}|${items.join("\u0001")}|${taskKey}|${todoKey}|${todosShown}|${agentKey}`;
		if (key === this.cacheKey) return this.cached;
		this.cacheKey = key;

		const kit = getKit(this.theme, config.preset, config.icons);
		const label = (name: string) => kit.paint.dim(name.padEnd(LABEL_WIDTH));
		const blocks: string[][] = [];
		if (view && todosShown) blocks.push(todoLines(kit, view, width, label, size));
		if (agents.length > 0) blocks.push(agentLines(kit, agents, now, width, label, size));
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
 *   agents   ◆ scout · Research pi rendering hooks · 1:23 · 12k tok
 *            ◆ researcher · Research subscription limits · 0:41 · 8k tok
 *            +2 more
 */
function agentLines(kit: Kit, agents: readonly RunningAgent[], now: number, width: number, label: (name: string) => string, size: DockSize): string[] {
	const { paint, icons, gap } = kit;
	const pad = INDENT + " ".repeat(LABEL_WIDTH);
	if (size === "compact") {
		// agents   🤖 6 · scout 0:10 · worker 0:20 · scout 0:30 …
		const each = agents.map((a) => `${paint.muted(a.role ?? a.agent)}${a.startedAt !== undefined ? ` ${paint.dim(formatClock(Math.max(0, now - a.startedAt)))}` : ""}`);
		return [withHint(kit, fit(`${INDENT}${label("agents")}${paint.secondary(icons.agent)}${gap(icons.agent)}${paint.muted(String(agents.length))}${paint.dim(" · ")}${each.join(paint.dim(" · "))}`, width), width)];
	}
	const max = size === "full" ? agents.length : MAX_AGENTS;
	const lines = agents.slice(0, max).map((a, i) => {
		const who = a.role ?? a.agent;
		const facts = [
			a.startedAt !== undefined ? formatClock(Math.max(0, now - a.startedAt)) : "",
			a.tokens !== undefined ? `${compactTokens(a.tokens)} tok` : "",
		].filter(Boolean);
		const tail = facts.length > 0 ? paint.dim(` · ${facts.join(" · ")}`) : "";
		const head = `${i === 0 ? `${INDENT}${label("agents")}` : pad}${paint.secondary(icons.agent)}${gap(icons.agent)}${paint.muted(who)}`;
		if (!a.goal) return fit(`${head}${tail}`, width);
		// The goal gives way first, so the time and tokens stay visible.
		const room = width - visibleWidth(head) - visibleWidth(tail) - 3;
		const goal = room >= 8 ? (visibleWidth(a.goal) > room ? truncateToWidth(a.goal, room, "…") : a.goal) : "";
		return fit(`${head}${goal ? `${paint.dim(" · ")}${paint.muted(goal)}` : ""}${tail}`, width);
	});
	if (agents.length > max) lines.push(`${pad}${paint.dim(`+${agents.length - max} more`)}`);
	lines[0] = withHint(kit, lines[0]!, width);
	return lines;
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

/**
 *   todos    ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━── 11/13
 *            ● Agents in the dock, recap           in progress
 *            ○ Todos in the dock                   next up
 *            +2 more
 */
function todoLines(kit: Kit, view: TodoView, width: number, label: (name: string) => string, size: DockSize): string[] {
	const { paint, icons, gap } = kit;
	const pad = INDENT + " ".repeat(LABEL_WIDTH);
	const bar = slimBar(kit, (view.done / view.total) * 100, TODO_BAR, "ok");
	const lines = [fit(`${INDENT}${label("todos")}${bar.styled} ${paint.muted(`${view.done}/${view.total}`)}`, width)];
	if (view.done === view.total) {
		lines[0] += ` ${paint.success(icons.done)} ${paint.dim("all done")}`;
		return lines;
	}
	if (size === "compact") {
		// todos    ━━━━━── 3/9 · ● What is in progress
		const now = view.active[0] ?? view.next[0];
		if (now) lines[0] = fit(`${lines[0]}${paint.dim(" · ")}${paint.accent(icons.todoActive)}${gap(icons.todoActive)}${paint.muted(now.subject)}`, width);
		return lines;
	}
	for (const t of view.active) lines.push(fit(`${pad}${paint.accent(icons.todoActive)}${gap(icons.todoActive)}${paint.muted(t.subject)}`, width));
	for (const t of view.next) lines.push(fit(`${pad}${paint.dim(icons.todoPending)}${gap(icons.todoPending)}${paint.muted(t.subject)}`, width));
	if (view.more > 0) lines.push(`${pad}${paint.dim(`+${view.more} more`)}`);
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
	const raw = (task.name ?? task.command).replace(/\s+/g, " ").trim();
	return raw.length > NAME_MAX ? `${raw.slice(0, NAME_MAX - 1)}…` : raw;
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
