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
import { colorToOklch, Container, oklchColor, Text, truncateToWidth, visibleWidth, wrapTextWithAnsi, type Component } from "@earendil-works/pi-tui";
import { formatDuration, shortenPath } from "../core/format.ts";
import type { IconSet } from "../core/config.ts";
import { oneLine } from "../core/text.ts";
import type { Kit } from "./design.ts";

const NAME_WIDTH = 6;
const RIGHT_MARGIN = 1;
const INDENT = " ";

type Args = Record<string, unknown>;

/** What the call does, in a few words: the command, the file, the query. Control codes in model-written arguments are removed. */
export function toolSummary(toolName: string, args: Args | undefined, cwd: string, home: string | undefined): string {
	return oneLine(summarize(toolName, args, cwd, home));
}

function summarize(toolName: string, args: Args | undefined, cwd: string, home: string | undefined): string {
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

/**
 * A row's status from pi's render context and Tau's row state. A row is
 * running only while it has no result: rows restored from a session never
 * start in this run, but they are done.
 */
export function rowStatus(
	context: { readonly executionStarted: boolean; readonly isPartial: boolean; readonly isError: boolean; readonly durationMs: number | undefined },
	state: { readonly lines?: number; readonly hasResult: boolean },
): StatusInput {
	return {
		isPartial: context.isPartial || !state.hasResult,
		isError: context.isError,
		...(context.durationMs !== undefined ? { durationMs: context.durationMs } : {}),
		...(state.lines !== undefined ? { lines: state.lines } : {}),
	};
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

/** Octicons per tool, the same family as the folder and flame; unknown tools get the generic tools icon. */
const NERD_TOOL_ICONS: ReadonlyArray<[RegExp, string]> = [
	[/^(bash|powershell|shell)$/, "\uf489"], // oct-terminal
	[/^read$/, "\uf4a5"], // oct-file
	[/^edit$/, "\uf448"], // oct-pencil
	[/^write$/, "\uf4c4"], // oct-file with plus
	[/^(grep|rg|search|find)$/, "\uf422"], // oct-search
	[/^ls$/, "\uf413"], // oct-file_directory
	[/^todo/, "\uf45e"], // oct-checklist
	[/^(web_|fetch|search_web)/, "\uf484"], // oct-globe
	[/^(subagent|agent)/, "\uf4be"], // oct-dependabot (robot)
	[/^bg_/, "\uf46a"], // oct-sync
];

export function toolIcon(iconSet: IconSet, toolName: string): string {
	if (iconSet === "ascii") return ">";
	if (iconSet === "unicode") return "›";
	for (const [pattern, icon] of NERD_TOOL_ICONS) if (pattern.test(toolName)) return icon;
	return "\uf425"; // oct-tools
}

/** One breath of a running tool's icon: 3 s, like the footer's waiting dot. */
export const TOOL_PULSE_MS = 3_000;
/** Frames in one breath: time-based, so a slower redraw only skips frames. */
const PULSE_FRAMES = 24;
const PULSE_SHADES = 16;
/** How far the icon fades towards the track at the bottom of a breath: still clearly there. */
const PULSE_DEPTH = 0.6;

/**
 * One row: the tool's icon (cyan while open), tool name, summary (cut to fit),
 * status on the right edge. `runningFor` (ms since the row started running):
 * its icon breathes in its own colour, full → dimmer → full, so a row that is
 * working reads apart from a finished one.
 */
export function toolRow(kit: Kit, name: string, summary: string, status: string, width: number, expanded = false, runningFor?: number): string {
	const { paint } = kit;
	name = oneLine(name);
	summary = oneLine(summary);
	const icon = toolIcon(kit.iconSet, name);
	// The same space after every icon, so tool names line up from row to row.
	const space = kit.iconSet === "nerd" ? "  " : " ";
	// Quiet greys: the answer's text stays the brightest thing on screen.
	const left = `${INDENT}${runningFor !== undefined ? breathe(kit, icon, runningFor) : expanded ? paint.accent(icon) : paint.secondary(icon)}${space}${paint.dim(name.padEnd(NAME_WIDTH))} `;
	const right = status ? `  ${status}` : "";
	// One cell free on the right, like the text margin; pi's scrollbar can sit in the last column.
	const room = Math.max(0, width - RIGHT_MARGIN - visibleWidth(left) - visibleWidth(right));
	const text = visibleWidth(summary) > room ? truncateToWidth(summary, room, "…") : summary;
	const fill = " ".repeat(Math.max(0, room - visibleWidth(text)));
	return `${left}${paint.muted(text)}${fill}${right}`;
}

/** Frame 0 is the resting colour (secondary), so a breath begins without a jump. */
function breathe(kit: Kit, icon: string, elapsed: number): string {
	const { fx } = kit;
	const rest = fx.palette.violet;
	// Same hue, only its lightness moved towards the track's (darker on dark themes, lighter
	// on light ones): mixing with the track itself would pull the hue towards its grey.
	const { l, c, h } = colorToOklch(rest);
	const faded = oklchColor(l + (colorToOklch(fx.palette.track).l - l) * PULSE_DEPTH, c * (1 - PULSE_DEPTH / 2), h);
	return fx.pulse(icon, Math.floor(Math.max(0, elapsed) / (TOOL_PULSE_MS / PULSE_FRAMES)), rest, faded, PULSE_FRAMES, PULSE_SHADES);
}

/** Lines of text in a tool result, or undefined when it has no text. */
export function resultLineCount(result: { content?: ReadonlyArray<{ type: string; text?: string }> } | undefined): number | undefined {
	const texts = (result?.content ?? []).filter((c) => c.type === "text" && typeof c.text === "string").map((c) => c.text!);
	if (texts.length === 0) return undefined;
	const text = texts.join("\n").replace(/\n+$/, "");
	return text === "" ? 0 : text.split("\n").length;
}

function seconds(ms: number): string {
	// Most tools finish in milliseconds; "0.0s" said nothing.
	if (ms < 1) return "<1ms";
	const rounded = Math.round(ms);
	return rounded < 1_000 ? `${rounded}ms` : formatDuration(Math.max(ms, 1_000));
}

interface RowState {
	lines?: number;
	/** When the icon started breathing (Date.now()). */
	pulseFrom?: number;
	/** The framed output, for a row opened with a click (set once there is a result). */
	output?: (width: number) => string[];
}

// ---- Grouping ----------------------------------------------------------------
// pi puts an empty line above every tool row. To keep the rows of one answer
// together, the first row of a run of collapsed, side-by-side tool calls draws
// the whole run and the others draw nothing (pi skips empty rows entirely). An
// expanded row breaks the run and draws itself, right above its output.

export interface RowView {
	/** The row's line; `open` when Tau shows its output right under it (after a click). */
	readonly line: (width: number, open: boolean) => string;
	/** Opened with pi's expand key (Ctrl+O): the row draws itself and pi draws the output. */
	readonly expanded: () => boolean;
	/** The tool's output for a click-opened row. */
	readonly output?: (width: number) => string[];
	/** Whether there is output yet (no result, nothing to open); defaults to having `output`. */
	readonly hasOutput?: () => boolean;
}

export class ToolGroups {
	/** Each tool call's group: calls drawn right after each other, in order (shared, growing array). */
	private readonly groupOf = new Map<string, readonly string[]>();
	private readonly rows = new Map<string, RowView>();
	/** The group being built; it continues into the next assistant message until something visible comes between. */
	private run: string[] = [];
	/** Parts already read per streaming message, so repeated updates read only what is new. */
	private readonly progress = new Map<string, number>();
	/** Rows opened with a click: their output is drawn right under them, inside the group. */
	private readonly opened = new Set<string>();
	/** Called when a click opens a row, before it is drawn taller (the host keeps it in place). */
	onOpen: (() => void) | undefined;

	isOpen(id: string): boolean {
		return this.opened.has(id);
	}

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

	/** Opened with pi's expand key. */
	isExpanded(id: string): boolean {
		return this.rows.get(id)?.expanded() ?? false;
	}

	clear(): void {
		this.groupOf.clear();
		this.rows.clear();
		this.progress.clear();
		this.opened.clear();
		this.run = [];
	}

	/** Opens or closes a row's output (a click); false when it has nothing to show yet. */
	toggle(id: string): boolean {
		if (this.opened.delete(id)) return true;
		const row = this.rows.get(id);
		if (!row?.output || !(row.hasOutput?.() ?? true)) return false;
		this.opened.add(id);
		return true;
	}

	/** The lines the row `id` draws: its run when it leads one, nothing when another row draws it. */
	linesFor(id: string, width: number): string[] {
		return this.layoutFor(id, width).lines;
	}

	/** The lines plus, for each line, the row it belongs to (so a click opens the right one). */
	layoutFor(id: string, width: number): { lines: string[]; owners: string[] } {
		const lines: string[] = [];
		const owners: string[] = [];
		const draw = (rowId: string, row: RowView) => {
			const open = this.opened.has(rowId) && !row.expanded() && row.output !== undefined && (row.hasOutput?.() ?? true);
			lines.push(row.line(width, open));
			owners.push(rowId);
			if (!open) return;
			for (const line of row.output!(width)) {
				lines.push(line);
				owners.push(rowId);
			}
		};
		const own = this.rows.get(id);
		if (!own) return { lines, owners };
		const group = this.groupOf.get(id);
		if (!group || own.expanded()) {
			draw(id, own);
			return { lines, owners };
		}
		const at = group.indexOf(id);
		const previous = at > 0 ? this.rows.get(group[at - 1]!) : undefined;
		if (previous && !previous.expanded()) return { lines, owners }; // drawn by the row above
		for (let i = at; i < group.length; i++) {
			const row = this.rows.get(group[i]!);
			if (!row || row.expanded()) break;
			draw(group[i]!, row);
		}
		return { lines, owners };
	}
}

/**
 * An expanded tool's output, hung under its row so it reads as that row's:
 *
 *    bash   rg -n tau src                              ✓ 0.3s · 6 lines
 *   │   $ rg -n tau src
 *   │   src/tau.ts:12: …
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
		// The bar under the tool's icon (column 1); the output starts where the summary does.
		const prefix = `${INDENT}${paint.dim("│")}   `;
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
export class ToolRowComponent implements Component {
	private readonly groups: ToolGroups;
	private readonly id: string;

	constructor(groups: ToolGroups, id: string) {
		this.groups = groups;
		this.id = id;
	}

	/** Which row each drawn line belongs to, from the last render. */
	private owners: string[] = [];

	render(width: number): string[] {
		const { lines, owners } = this.groups.layoutFor(this.id, width);
		this.owners = owners;
		return lines;
	}

	/**
	 * A click on any drawn line opens or closes the row that line belongs to,
	 * not the row that happens to draw the group (pi would toggle that one).
	 * A row opened with pi's expand key is left to pi.
	 */
	handleMouse(event: { type: string; button: string; y: number }): { handled: true } | undefined {
		if (event.type !== "click" || event.button !== "left") return undefined;
		const owner = this.owners[event.y];
		if (!owner) return undefined;
		if (this.groups.isExpanded(owner)) return owner === this.id ? undefined : { handled: true };
		const wasOpen = this.groups.isOpen(owner);
		if (this.groups.toggle(owner) && !wasOpen) this.groups.onOpen?.();
		return { handled: true };
	}

	invalidate(): void {}
}

/** Replaces the shell of every tool row; keeps each tool's own output renderer for the expanded view. */
export function compactToolRenderer(
	kitFor: (theme: Theme) => Kit,
	home: string | undefined,
	enabled: () => boolean,
	groups: ToolGroups,
	/** Animate running rows; off when Tau's status line is off (redraws are then too slow for it). */
	animate: () => boolean = () => true,
	now: () => number = Date.now,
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
					line: (width, open) => {
						const kit = kitFor(theme);
						const status = rowStatus(context, { hasResult: state.output !== undefined, ...(state.lines !== undefined ? { lines: state.lines } : {}) });
						// From the moment the row appears (also while the command is still being written), timed
						// from then. Not when expanded: streamed output can push the row above the screen, and a
						// change up there makes pi redraw everything, every frame.
						const pulse = status.isPartial && !context.expanded && animate();
						if (pulse) state.pulseFrom ??= now();
						const runningFor = pulse ? now() - state.pulseFrom! : undefined;
						return toolRow(kit, toolName, summary, toolStatus(kit, status), width, context.expanded || open, runningFor);
					},
					expanded: () => context.expanded,
					output: (width) => state.output?.(width) ?? [],
					hasOutput: () => state.output !== undefined,
				});
				return new ToolRowComponent(groups, context.toolCallId);
			},
			renderResult: (result, options, theme, context) => {
				const state = context.state as RowState;
				state.lines = resultLineCount(result as never);
				const frame = () => {
					const own = base?.renderResult?.(result, { ...options, expanded: true }, theme, context);
					const text = (result.content ?? []).map((c) => ("text" in c && typeof c.text === "string" ? c.text : "")).join("\n");
					// The row cuts a long command; the expanded view starts with all of it.
					const command = toolName === "bash" && typeof (context.args as Args)?.command === "string" ? ((context.args as Args).command as string) : undefined;
					const header = command ? command.split("\n").map((line, i) => `${i === 0 ? "$" : " "} ${line}`) : [];
					return new OutputFrame(() => kitFor(theme), own ?? new Text(kitFor(theme).paint.muted(text), 0, 0), header);
				};
				// A click opens the output under the row (drawn by the group); pi's expand key draws it here.
				let cached: OutputFrame | undefined;
				state.output = (width) => (cached ??= frame()).render(width);
				if (!options.expanded) return new Container();
				return frame();
			},
		};
	};
}
