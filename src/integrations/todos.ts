// Reads rpiv-todo's task list without touching the package. Every successful
// `todo` call returns the whole list under `details`, and every change is also
// saved as an `rpiv-todo-state` session entry; rpiv-todo rebuilds itself from
// the same two sources (state/replay.ts), and documents the shape as fixed.

export type TodoStatus = "pending" | "in_progress" | "completed" | "deleted";

export interface Todo {
	readonly id: number;
	readonly subject: string;
	readonly activeForm?: string;
	readonly status: TodoStatus;
}

export const TODO_TOOL = "todo";
const STATE_ENTRY = "rpiv-todo-state";
const STATUSES = new Set<unknown>(["pending", "in_progress", "completed", "deleted"]);

/** The task list in a `todo` result's details, or undefined when it is not one. */
export function todosFromDetails(details: unknown): Todo[] | undefined {
	if (!details || typeof details !== "object") return undefined;
	const tasks = (details as { tasks?: unknown }).tasks;
	if (!Array.isArray(tasks)) return undefined;
	const out: Todo[] = [];
	for (const raw of tasks) {
		if (!raw || typeof raw !== "object") return undefined;
		const t = raw as Record<string, unknown>;
		if (!Number.isSafeInteger(t.id) || typeof t.subject !== "string" || !STATUSES.has(t.status)) return undefined;
		out.push({
			id: t.id as number,
			subject: t.subject,
			status: t.status as TodoStatus,
			...(typeof t.activeForm === "string" ? { activeForm: t.activeForm } : {}),
		});
	}
	return out;
}

/**
 * The latest list on a session branch: state entries win when present (they
 * record every change, also ones made through other tools); otherwise the last
 * `todo` tool result. Undefined when the branch has neither.
 */
export function replayTodos(entries: Iterable<unknown>): Todo[] | undefined {
	let fromState: Todo[] | undefined;
	let fromResult: Todo[] | undefined;
	for (const entry of entries) {
		const e = entry as { type?: string; customType?: string; data?: unknown; message?: { role?: string; toolName?: string; details?: unknown } };
		if (e?.type === "custom" && e.customType === STATE_ENTRY) {
			fromState = todosFromDetails(e.data) ?? fromState;
		} else if (e?.type === "message" && e.message?.role === "toolResult" && e.message.toolName === TODO_TOOL) {
			fromResult = todosFromDetails(e.message.details) ?? fromResult;
		}
	}
	return fromState ?? fromResult;
}

export interface TodoView {
	readonly done: number;
	readonly total: number;
	readonly active: readonly Todo[];
	readonly next: readonly Todo[];
	/** Open todos not shown in `active` or `next`. */
	readonly more: number;
	/** Every todo but deleted ones, in list order: the whole checklist. */
	readonly all: readonly Todo[];
}

/** What the dock shows: progress, everything in progress, then the next few pending. */
export function todoView(todos: readonly Todo[], maxNext = 3): TodoView | undefined {
	const visible = todos.filter((t) => t.status !== "deleted");
	if (visible.length === 0) return undefined;
	const active = visible.filter((t) => t.status === "in_progress");
	const pending = visible.filter((t) => t.status === "pending");
	return {
		done: visible.filter((t) => t.status === "completed").length,
		total: visible.length,
		active,
		next: pending.slice(0, maxNext),
		more: Math.max(0, pending.length - maxNext),
		all: visible,
	};
}
