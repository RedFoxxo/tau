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
import { Container, Text, truncateToWidth, visibleWidth, type Component } from "@earendil-works/pi-tui";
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

/** One row: marker, tool name, summary (cut to fit), status on the right edge. */
export function toolRow(kit: Kit, name: string, summary: string, status: string, width: number): string {
	const { paint } = kit;
	const left = `${INDENT}${paint.dim("▸")} ${paint.muted(name.padEnd(NAME_WIDTH))} `;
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

/** The call line; reads the status at render time, so it follows the tool's progress. */
class ToolRowComponent implements Component {
	private readonly kit: () => Kit;
	private readonly name: string;
	private readonly summary: string;
	private readonly status: () => StatusInput;

	constructor(kit: () => Kit, name: string, summary: string, status: () => StatusInput) {
		this.kit = kit;
		this.name = name;
		this.summary = summary;
		this.status = status;
	}

	render(width: number): string[] {
		const kit = this.kit();
		return [toolRow(kit, this.name, this.summary, toolStatus(kit, this.status()), width)];
	}

	invalidate(): void {}
}

/** Replaces the shell of every tool row; keeps each tool's own output renderer for the expanded view. */
export function compactToolRenderer(kitFor: (theme: Theme) => Kit, home: string | undefined, enabled: () => boolean): ToolRendererResolver {
	return (toolName, next) => {
		const base: ToolRenderers | undefined = next();
		if (!enabled()) return base;
		return {
			renderShell: "self",
			renderCall: (args, theme, context) => {
				const state = context.state as RowState;
				return new ToolRowComponent(() => kitFor(theme), toolName, toolSummary(toolName, args as Args, context.cwd, home), () => ({
					isPartial: !context.executionStarted || context.isPartial,
					isError: context.isError,
					durationMs: context.durationMs,
					lines: state.lines,
				}));
			},
			renderResult: (result, options, theme, context) => {
				(context.state as RowState).lines = resultLineCount(result as never);
				if (!options.expanded) return new Container();
				const own = base?.renderResult?.(result, options, theme, context);
				if (own) return own;
				const text = (result.content ?? []).map((c) => ("text" in c && typeof c.text === "string" ? c.text : "")).join("\n");
				return new Text(kitFor(theme).paint.muted(text), 3, 0);
			},
		};
	};
}
