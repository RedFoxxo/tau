// Compact tool rows (pi.registerToolRenderer): one line per tool call, the
// status on the right edge, the output only when expanded (Ctrl+O or a click).
//
//   ▸ bash   rg -n "tau" src                                  ✓ 0.4s · 12 lines
//   ▸ read   ~/tau/src/ui/footer.ts:158-200                   ✓ 43 lines
//   ▸ edit   src/ui/bar.ts · 2 edits                          running
//
// Expanded output is drawn by the tool's own renderer (pi's built-in ones for
// bash, read, edit…), so nothing is lost; Tau only replaces the shell around it.

import type { Theme, ToolRendererResolver, ToolRenderers } from "@earendil-works/pi-coding-agent";
import { Container, Text, truncateToWidth, visibleWidth, wrapTextWithAnsi, type Component } from "@earendil-works/pi-tui";
import { formatDuration, shortenPath } from "../core/format.ts";
import type { Kit } from "./design.ts";

const NAME_WIDTH = 6;
const INDENT = " ";

type Args = Record<string, unknown>;

/** What the call does, in a few words: the command, the file, the query. */
export function toolSummary(toolName: string, args: Args | undefined, cwd: string, home: string | undefined): string {
	const a = args ?? {};
	const str = (key: string) => (typeof a[key] === "string" ? (a[key] as string) : undefined);
	const path = (p: string) => {
		if (cwd !== home && (p === cwd || p.startsWith(`${cwd}/`))) return p.slice(cwd.length + 1) || ".";
		return shortenPath(p, home, 200);
	};
	switch (toolName) {
		case "bash":
			return (str("command") ?? "").split("\n")[0]!.trim();
		case "read": {
			const p = str("path");
			if (!p) return "";
			const offset = typeof a.offset === "number" ? a.offset : undefined;
			const limit = typeof a.limit === "number" ? a.limit : undefined;
			const range = offset !== undefined ? `:${offset}${limit !== undefined ? `-${offset + limit - 1}` : ""}` : "";
			return `${path(p)}${range}`;
		}
		case "edit": {
			const p = str("path");
			const edits = Array.isArray(a.edits) ? a.edits.length : 0;
			return p ? `${path(p)}${edits > 1 ? ` · ${edits} edits` : ""}` : "";
		}
		case "write":
		case "ls":
		case "find":
		case "grep": {
			const p = str("path");
			const pattern = str("pattern");
			return [pattern, p ? path(p) : undefined].filter(Boolean).join("  ");
		}
		default: {
			// Other tools (extensions, MCP): the first short text argument says most.
			for (const value of Object.values(a)) if (typeof value === "string" && value.trim()) return value.split("\n")[0]!.trim();
			return "";
		}
	}
}

export interface StatusInput {
	readonly isPartial: boolean;
	readonly isError: boolean;
	readonly durationMs?: number;
	readonly lines?: number;
}

/** "running", "✓ 0.3s · 12 lines" or "✗ 1.2s". */
export function toolStatus(kit: Kit, s: StatusInput): string {
	const { paint, icons } = kit;
	if (s.isPartial) return paint.dim("running");
	const parts: string[] = [];
	if (s.durationMs !== undefined) parts.push(seconds(s.durationMs));
	if (!s.isError && s.lines !== undefined) parts.push(`${s.lines} line${s.lines === 1 ? "" : "s"}`);
	const icon = s.isError ? paint.error(icons.failed) : paint.success(icons.done);
	return parts.length > 0 ? `${icon} ${paint.dim(parts.join(" · "))}` : icon;
}

/** One row: marker (▾ when expanded), tool name, summary (cut to fit), status on the right edge. */
export function toolRow(kit: Kit, name: string, summary: string, status: string, width: number, expanded = false): string {
	const { paint } = kit;
	const left = `${INDENT}${expanded ? paint.accent("▾") : paint.dim("▸")} ${paint.muted(name.padEnd(NAME_WIDTH))} `;
	const right = status ? `  ${status}` : "";
	const room = Math.max(0, width - visibleWidth(left) - visibleWidth(right));
	const text = visibleWidth(summary) > room ? truncateToWidth(summary, room, "…") : summary;
	const gap = " ".repeat(Math.max(0, room - visibleWidth(text)));
	return `${left}${paint.text(text)}${gap}${right}`;
}

/** Lines of text in a tool result, or undefined when it has no text. */
export function resultLineCount(result: { content?: ReadonlyArray<{ type: string; text?: string }> } | undefined): number | undefined {
	const texts = (result?.content ?? []).filter((c) => c.type === "text" && typeof c.text === "string").map((c) => c.text!);
	if (texts.length === 0) return undefined;
	const text = texts.join("\n").replace(/\n+$/, "");
	return text === "" ? 0 : text.split("\n").length;
}

function seconds(ms: number): string {
	return ms < 1_000 ? `${(ms / 1_000).toFixed(1)}s` : formatDuration(ms);
}

interface RowState {
	lines?: number;
}

// ---- Grouping ----------------------------------------------------------------
// pi puts an empty line above every tool row. To keep the rows of one answer
// together, the first row of a run of collapsed, side-by-side tool calls draws
// the whole run and the others draw nothing (pi skips empty rows entirely). An
// expanded row breaks the run and draws itself, right above its output.

export interface RowView {
	readonly line: (width: number) => string;
	readonly expanded: () => boolean;
}

export class ToolGroups {
	/** Each tool call's group: calls drawn right after each other, in order (shared, growing array). */
	private readonly groupOf = new Map<string, readonly string[]>();
	private readonly rows = new Map<string, RowView>();
	/** The group being built; it continues into the next assistant message until something visible comes between. */
	private run: string[] = [];
	/** Parts already read per streaming message, so repeated updates read only what is new. */
	private readonly progress = new Map<string, number>();

	/**
	 * Learns the groups from an assistant message's content, in the order pi
	 * draws it. Called on every streaming update (with the message's `key`) so
	 * rows join their group from the first frame: tool calls count at once,
	 * while a text or thinking part still being written waits until it is
	 * followed by another part or the message is `final`.
	 */
	addMessage(
		content: ReadonlyArray<{ type?: string; id?: string; text?: string; thinking?: string }> | undefined,
		options: { readonly key?: string; readonly final?: boolean } = {},
	): void {
		const parts = content ?? [];
		const final = options.final ?? options.key === undefined;
		let i = options.key !== undefined ? (this.progress.get(options.key) ?? 0) : 0;
		for (; i < parts.length; i++) {
			const part = parts[i];
			if (part?.type === "toolCall" && typeof part.id === "string") {
				if (!this.groupOf.has(part.id)) {
					this.run.push(part.id);
					this.groupOf.set(part.id, this.run);
				}
				continue;
			}
			if (i === parts.length - 1 && !final) break; // still being written
			if (isVisible(part)) this.breakRun();
		}
		if (options.key !== undefined) {
			if (final) this.progress.delete(options.key);
			else this.progress.set(options.key, i);
		}
	}

	/** Something visible was drawn (the user's message, a notice): the next tool call starts a new group. */
	breakRun(): void {
		this.run = [];
	}

	register(id: string, view: RowView): void {
		this.rows.set(id, view);
	}

	clear(): void {
		this.groupOf.clear();
		this.rows.clear();
		this.progress.clear();
		this.run = [];
	}

	/** The lines the row `id` draws: its run when it leads one, nothing when another row draws it. */
	linesFor(id: string, width: number): string[] {
		const own = this.rows.get(id);
		if (!own) return [];
		const group = this.groupOf.get(id);
		if (!group || own.expanded()) return [own.line(width)];
		const at = group.indexOf(id);
		const previous = at > 0 ? this.rows.get(group[at - 1]!) : undefined;
		if (previous && !previous.expanded()) return []; // drawn by the row above
		const out: string[] = [];
		for (let i = at; i < group.length; i++) {
			const row = this.rows.get(group[i]!);
			if (!row || row.expanded()) break;
			out.push(row.line(width));
		}
		return out;
	}
}

/**
 * An expanded tool's output, hung under its row so it reads as that row's:
 *
 *   ▾ bash   rg -n tau src                              ✓ 0.3s · 6 lines
 *     │ $ rg -n tau src
 *     │ src/tau.ts:12: …
 *
 * `header` lines (the full command for bash) come first. Empty lines at the
 * edges of the tool's own output are dropped.
 */
export class OutputFrame implements Component {
	private readonly kit: () => Kit;
	private readonly inner: Component;
	private readonly header: readonly string[];

	constructor(kit: () => Kit, inner: Component, header: readonly string[] = []) {
		this.kit = kit;
		this.inner = inner;
		this.header = header;
	}

	render(width: number): string[] {
		const { paint } = this.kit();
		const prefix = `${INDENT}  ${paint.dim("│")} `;
		const room = Math.max(10, width - visibleWidth(prefix));
		const head = this.header.flatMap((line) => wrapTextWithAnsi(paint.muted(line), room));
		const body = this.inner.render(room);
		let start = 0;
		let end = body.length;
		while (start < end && body[start]!.replace(/\x1b\[[0-9;]*m/g, "").trim() === "") start++;
		while (end > start && body[end - 1]!.replace(/\x1b\[[0-9;]*m/g, "").trim() === "") end--;
		return [...head, ...body.slice(start, end)].map((line) => `${prefix}${line}`);
	}

	invalidate(): void {
		this.inner.invalidate?.();
	}
}

/** Text or thinking pi draws between tool rows; empty parts draw nothing. */
function isVisible(part: { type?: string; text?: string; thinking?: string } | undefined): boolean {
	if (part?.type === "text") return part.text === undefined || part.text.trim() !== "";
	if (part?.type === "thinking") return part.thinking === undefined || part.thinking.trim() !== "";
	return part !== undefined;
}

/** The call line(s) of one tool row, as decided by the groups at render time. */
class ToolRowComponent implements Component {
	private readonly groups: ToolGroups;
	private readonly id: string;

	constructor(groups: ToolGroups, id: string) {
		this.groups = groups;
		this.id = id;
	}

	render(width: number): string[] {
		return this.groups.linesFor(this.id, width);
	}

	invalidate(): void {}
}

/** Replaces the shell of every tool row; keeps each tool's own output renderer for the expanded view. */
export function compactToolRenderer(
	kitFor: (theme: Theme) => Kit,
	home: string | undefined,
	enabled: () => boolean,
	groups: ToolGroups,
): ToolRendererResolver {
	return (toolName, next) => {
		const base: ToolRenderers | undefined = next();
		if (!enabled()) return base;
		return {
			renderShell: "self",
			renderCall: (args, theme, context) => {
				const state = context.state as RowState;
				const summary = toolSummary(toolName, args as Args, context.cwd, home);
				groups.register(context.toolCallId, {
					line: (width) => {
						const kit = kitFor(theme);
						const status = { isPartial: !context.executionStarted || context.isPartial, isError: context.isError, durationMs: context.durationMs, lines: state.lines };
						return toolRow(kit, toolName, summary, toolStatus(kit, status), width, context.expanded);
					},
					expanded: () => context.expanded,
				});
				return new ToolRowComponent(groups, context.toolCallId);
			},
			renderResult: (result, options, theme, context) => {
				(context.state as RowState).lines = resultLineCount(result as never);
				if (!options.expanded) return new Container();
				const own = base?.renderResult?.(result, options, theme, context);
				const text = (result.content ?? []).map((c) => ("text" in c && typeof c.text === "string" ? c.text : "")).join("\n");
				// The row cuts a long command; the expanded view starts with all of it.
				const command = toolName === "bash" && typeof (context.args as Args)?.command === "string" ? ((context.args as Args).command as string) : undefined;
				const header = command ? command.split("\n").map((line, i) => `${i === 0 ? "$" : " "} ${line}`) : [];
				return new OutputFrame(() => kitFor(theme), own ?? new Text(kitFor(theme).paint.muted(text), 0, 0), header);
			},
		};
	};
}
