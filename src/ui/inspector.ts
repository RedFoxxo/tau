// Alt+A: the agent inspector. Every subagent of this session in one list, and
// what the selected one is doing, told as steps:
//
//   ╭─ τ tau · agents ───────────────────────────────────────────────────╮
//   │ Agents                            1 running  ·  4 finished  ·  $1.30 │
//   │      agent    task             provider  model  thinking time  cost │
//   │ › ⠋  worker   Add the ms365 …  anthropic sonnet medium   0:42 $0.21 │
//   │   ✓  scout    Map the fleet …  anthropic haiku  low      3:00 $0.17 │
//   │ ─────────────────────────────────────────────────────────────────── │
//   │ worker  Add the ms365 confirm list and bump plugin versions  running │
//   │ anthropic-team / claude-sonnet-5-5 · thinking medium · 200k window  │
//   │ 38k in   4k out   812k cached   25 tools   14 turns   0:42    $0.21 │
//   │ ─────────────────────────────────────────────────────────────────── │
//   │   ∴ The confirm list has to match endpoints.json, so I'll read …    │
//   │     ▸ 2 reads  confirm-tools.json, endpoints.json                 ✓ │
//   │ ─────────────────────────────────────────────────────────────────── │
//   │ ↑↓ worker   PgUp PgDn scroll   x every call   s steer   D stop  …   │
//   ╰─────────────────────────────────────────────────────────────────────╯
//
// Layout rules: one column grid for the header and every row (titles never
// wider than their column), text in white or grey, colour only where it means
// something (✓ ✗, running, cost). Anything a worker wrote is stripped of
// terminal control codes before it is drawn.

import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { Input, matchesKey, truncateToWidth, visibleWidth, type TUI } from "@earendil-works/pi-tui";
import type { TauConfig } from "../core/config.ts";
import { formatClock, formatTokens } from "../core/format.ts";
import { isLive, targetOf, type Fleet, type Worker } from "../integrations/fleet.ts";
import type { Step, ToolStep } from "../integrations/session-log.ts";
import { oneLine, stripControl } from "../core/text.ts";
import { getKit, type Kit } from "./design.ts";
import { renderPanel } from "./panel.ts";

const PANEL_CHROME = 6;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const ASCII_SPIN = ["-", "\\", "|", "/"];
const FRAME_MS = 80;
const POLL_MS = 1_000;
const NOTICE_MS = 5_000;
/** The result column at the right of every tool line: "112 lines  ✓". */
const RESULT_WIDTH = 16;

export interface InspectorDeps {
	readonly fleet: Fleet;
	readonly config: () => TauConfig;
	readonly now: () => number;
	/** Ask pi-subagents for a fresh status (after a remote control). */
	readonly refresh: () => void;
}

export async function openInspector(ctx: ExtensionContext, deps: InspectorDeps): Promise<void> {
	await ctx.ui.custom<void>((tui, theme, _keybindings, done) => new InspectorView(tui, theme, deps, done), {
		overlay: true,
		overlayOptions: { anchor: "center", width: "94%", minWidth: 60, maxHeight: "92%" },
	});
}

/** Steer and stop hold on to the worker they were opened for, even if the list changes meanwhile. */
type Mode = { kind: "browse" } | { kind: "steer"; input: Input; follow: boolean; worker: Worker } | { kind: "stop"; worker: Worker };
/** Spinner placeholder in the cached transcript, swapped for the frame's glyph on the visible lines. */
const SPIN_MARK = "\u{F0000}";

export class InspectorView {
	private readonly tui: Pick<TUI, "requestRender"> & { terminal: { rows: number } };
	private readonly theme: Theme;
	private readonly deps: InspectorDeps;
	private readonly done: () => void;
	private selected: string | undefined;
	private scroll = 0;
	/** Stick to the newest step while the selected worker runs, until the user scrolls up. */
	private follow = true;
	private expanded = false;
	private thinking = true;
	private mode: Mode = { kind: "browse" };
	private notice: { text: string; ok: boolean; until: number } | undefined;
	private frame = 0;
	private bodyRows = 10;
	/** The transcript, built once per change (not per frame). */
	private body: { key: string; lines: string[] } | undefined;
	private readonly timers: Array<ReturnType<typeof setInterval>> = [];

	constructor(tui: InspectorView["tui"], theme: Theme, deps: InspectorDeps, done: () => void) {
		this.tui = tui;
		this.theme = theme;
		this.deps = deps;
		this.done = done;
		const workers = deps.fleet.workers();
		this.selected = (workers.find(isLive) ?? workers[0])?.key;
		this.timers.push(
			setInterval(() => {
				this.frame++;
				if (this.deps.fleet.workers().some(isLive) || this.notice) this.tui.requestRender();
			}, FRAME_MS),
			setInterval(() => {
				if (this.deps.fleet.pollLogs()) this.tui.requestRender();
			}, POLL_MS),
		);
		for (const t of this.timers) t.unref?.();
	}

	dispose(): void {
		for (const t of this.timers.splice(0)) clearInterval(t);
	}

	invalidate(): void {}

	private close(): void {
		this.dispose();
		this.done();
	}

	private workers(): readonly Worker[] {
		return this.deps.fleet.workers();
	}

	private current(): Worker | undefined {
		const all = this.workers();
		return all.find((w) => w.key === this.selected) ?? all[0];
	}

	// ---- input ----

	handleInput(data: string): void {
		if (this.mode.kind === "steer") return this.steerInput(data, this.mode);
		if (this.mode.kind === "stop") return this.stopInput(data, this.mode.worker);
		const all = this.workers();
		const at = Math.max(0, all.findIndex((w) => w.key === this.current()?.key));
		const select = (i: number) => {
			if (all.length === 0) return;
			this.selected = all[(i + all.length) % all.length]!.key;
			this.scroll = 0;
			this.follow = true;
		};
		if (matchesKey(data, "escape") || data === "q" || matchesKey(data, "ctrl+c")) return this.close();
		if (matchesKey(data, "up") || data === "k") select(at - 1);
		else if (matchesKey(data, "down") || data === "j") select(at + 1);
		else if (matchesKey(data, "pageUp") || data === "K" || matchesKey(data, "shift+k")) this.scrollBy(-Math.max(1, this.bodyRows - 2));
		else if (matchesKey(data, "pageDown") || data === "J" || matchesKey(data, "shift+j")) this.scrollBy(Math.max(1, this.bodyRows - 2));
		else if (matchesKey(data, "home")) {
			this.scroll = 0;
			this.follow = false;
		} else if (matchesKey(data, "end")) this.follow = true;
		else if (data === "x" || matchesKey(data, "ctrl+o")) this.expanded = !this.expanded;
		else if (data === "t") this.thinking = !this.thinking;
		else if (data === "s") this.startSteer();
		else if (data === "D" || matchesKey(data, "shift+d")) this.startStop();
		this.tui.requestRender();
	}

	private scrollBy(rows: number): void {
		this.scroll = Math.max(0, this.scroll + rows);
		this.follow = false; // render() turns it back on at the bottom
	}

	private startSteer(): void {
		const w = this.current();
		if (!w || !isLive(w)) return this.say(w ? `${w.agent} has finished: nothing to steer` : "No agent selected", false);
		const input = new Input({ prompt: "" });
		input.focused = true;
		this.mode = { kind: "steer", input, follow: false, worker: w };
	}

	private steerInput(data: string, mode: Extract<Mode, { kind: "steer" }>): void {
		if (matchesKey(data, "escape")) this.mode = { kind: "browse" };
		else if (matchesKey(data, "tab")) mode.follow = !mode.follow;
		else if (matchesKey(data, "enter")) {
			const message = mode.input.getValue().trim();
			const w = mode.worker;
			this.mode = { kind: "browse" };
			if (message && w) {
				this.say(`Sending to ${w.agent}…`, true);
				void this.deps.fleet.steer(w, message, mode.follow ? "follow_up" : "steer").then((r) => {
					this.say(r.ok ? `${w.agent} got your message${mode.follow ? " (when it would finish)" : ""}` : `Not sent: ${r.error}`, r.ok);
					this.deps.refresh();
				});
			}
		} else mode.input.handleInput(data);
		this.tui.requestRender();
	}

	private startStop(): void {
		const w = this.current();
		if (!w || !isLive(w)) return this.say(w ? `${w.agent} has already finished` : "No agent selected", false);
		this.mode = { kind: "stop", worker: w };
	}

	private stopInput(data: string, w: Worker): void {
		this.mode = { kind: "browse" };
		if (matchesKey(data, "enter") || data === "y") {
			this.say(`Stopping ${w.agent}…`, true);
			void this.deps.fleet.stop(w).then((r) => {
				this.say(r.ok ? `${w.agent} is stopping` : `Not stopped: ${r.error}`, r.ok);
				this.deps.refresh();
			});
		}
		this.tui.requestRender();
	}

	private say(text: string, ok: boolean): void {
		this.notice = { text, ok, until: this.deps.now() + NOTICE_MS };
		this.tui.requestRender();
	}

	// ---- drawing ----

	render(width: number): string[] {
		const config = this.deps.config();
		const kit = getKit(this.theme, config.preset, config.icons);
		const inner = Math.max(20, width - PANEL_CHROME);
		// The overlay may use 92% of the terminal; the panel's border takes two of those rows.
		const rows = Math.max(8, Math.floor((this.tui.terminal.rows || 40) * 0.92) - 2);
		const workers = this.workers();
		const w = this.current();
		const spin = (config.icons === "ascii" ? ASCII_SPIN : SPIN)[this.frame % (config.icons === "ascii" ? ASCII_SPIN.length : SPIN.length)]!;
		const now = this.deps.now();
		const rule = kit.paint.separator(kit.lines.h.repeat(inner));

		// The list gets about a third of the height and scrolls to keep the selected one in view.
		const listRows = Math.max(3, Math.floor(rows / 3));
		const top = [summaryLine(kit, workers, inner), "", ...rosterWindow(kit, workers, w?.key, inner, now, spin, listRows), rule];
		const head = w ? [...detailLines(kit, w, inner, now), rule] : [];
		const body = w ? this.transcript(kit, w, inner) : [kit.paint.dim("  No subagents in this session yet.")];
		const foot = [rule, this.footLine(kit, inner, body.length)];

		this.bodyRows = Math.max(3, rows - top.length - head.length - foot.length);
		const maxScroll = Math.max(0, body.length - this.bodyRows);
		if (this.follow) this.scroll = maxScroll;
		this.scroll = Math.min(this.scroll, maxScroll);
		if (this.scroll >= maxScroll) this.follow = true;
		const view = body.slice(this.scroll, this.scroll + this.bodyRows).map((l) => (l.includes(SPIN_MARK) ? l.replaceAll(SPIN_MARK, spin) : l));
		while (view.length < this.bodyRows) view.push("");
		foot[1] = this.footLine(kit, inner, body.length);

		const title = `${kit.paint.brand(`${kit.icons.brand} tau`)}${kit.paint.dim(" · agents")}`;
		return renderPanel([...top, ...head, ...view, ...foot], width, title, kit, this.theme, { padY: 0 });
	}

	/** The selected worker's steps, rebuilt only when they, the width or the view options change. */
	private transcript(kit: Kit, w: Worker, inner: number): string[] {
		const log = this.deps.fleet.log(w);
		const key = [w.key, log?.version ?? -1, log?.error ?? "", w.sessionFile ?? "", w.state, w.now?.tool ?? "", w.now?.target ?? "", inner, this.expanded, this.thinking, kit.preset, kit.iconSet].join("|");
		if (this.body?.key !== key) {
			this.body = { key, lines: transcriptLines(kit, w, log?.steps, log?.error, inner, { expanded: this.expanded, thinking: this.thinking, spin: SPIN_MARK }) };
		}
		return this.body.lines;
	}

	private footLine(kit: Kit, inner: number, total: number): string {
		const { paint } = kit;
		if (this.mode.kind === "steer") {
			const how = this.mode.follow ? "when it would finish" : "now";
			const hint = `${paint.dim("Tab")} ${paint.muted(how)}   ${paint.dim("Enter")} ${paint.muted("send")}   ${paint.dim("Esc")} ${paint.muted("cancel")}`;
			const label = `${paint.accent("steer")} ${paint.dim("›")} `;
			const field = this.mode.input.render(Math.max(10, inner - visibleWidth(label) - visibleWidth(hint) - 2))[0] ?? "";
			return fitTo(`${label}${field}  ${hint}`, inner);
		}
		if (this.mode.kind === "stop") {
			const w = this.mode.worker;
			const what = w.background
				? `Stop ${oneLine(w.agent)}? It ends now; what it changed stays.`
				: `Interrupt ${oneLine(w.agent)}? Its whole run pauses (other agents in it too); the main agent can resume it.`;
			return fitTo(`${paint.error(what)}   ${paint.dim("Enter")} ${paint.muted("yes")}   ${paint.dim("Esc")} ${paint.muted("no")}`, inner);
		}
		if (this.notice && this.notice.until > this.deps.now()) return fitTo((this.notice.ok ? paint.success : paint.error)(this.notice.text), inner);
		this.notice = undefined;
		const keys = [["↑↓", "agent"], ["PgUp PgDn", "scroll"], ["x", this.expanded ? "fold steps" : "every call"], ["t", this.thinking ? "hide thinking" : "thinking"], ["s", "steer"], ["D", "stop"], ["Esc", "close"]]
			.map(([k, what]) => `${paint.muted(k!)} ${paint.dim(what!)}`)
			.join("   ");
		const pos = total > this.bodyRows ? paint.dim(`${this.scroll + 1}–${Math.min(total, this.scroll + this.bodyRows)} / ${total}`) : "";
		const room = inner - visibleWidth(pos) - 2;
		const k = visibleWidth(keys) > room ? truncateToWidth(keys, room, "…") : keys;
		return `${k}${" ".repeat(Math.max(1, inner - visibleWidth(k) - visibleWidth(pos)))}${pos}`;
	}
}

// ---- pieces (pure, so they can be tested) ----

/** "Agents                        1 running  ·  4 finished  ·  $1.30" */
export function summaryLine(kit: Kit, workers: readonly Worker[], inner: number): string {
	const { paint } = kit;
	const live = workers.filter(isLive).length;
	const cost = workers.reduce((sum, w) => sum + (w.cost ?? 0), 0);
	const parts = [live > 0 ? paint.accent(`${live} running`) : "", workers.length - live > 0 ? paint.muted(`${workers.length - live} finished`) : "", cost > 0 ? paint.warning(money(cost)) : ""].filter(Boolean);
	const title = paint.text("Agents");
	const right = parts.join(paint.dim("  ·  "));
	return `${title}${" ".repeat(Math.max(1, inner - visibleWidth(title) - visibleWidth(right)))}${right}`;
}

interface Column {
	readonly key: string;
	readonly title: string;
	/** Fixed width, or "flex" for the one that takes what is left. */
	readonly width: number | "flex";
	readonly gap: number;
	readonly right?: boolean;
	/** Narrow overlays drop the lowest first (0 = never). */
	readonly drop: number;
}

/** Every title fits its column; "task" takes the rest, so the numbers sit on the right edge. */
const COLUMNS: readonly Column[] = [
	{ key: "mark", title: "", width: 2, gap: 0, drop: 0 },
	{ key: "status", title: "", width: 1, gap: 0, drop: 0 },
	{ key: "agent", title: "agent", width: 10, gap: 2, drop: 0 },
	{ key: "task", title: "task", width: "flex", gap: 1, drop: 0 },
	{ key: "provider", title: "provider", width: 14, gap: 2, drop: 4 },
	{ key: "model", title: "model", width: 16, gap: 2, drop: 1 },
	{ key: "effort", title: "thinking", width: 8, gap: 2, drop: 3 },
	{ key: "time", title: "time", width: 5, gap: 2, right: true, drop: 0 },
	{ key: "context", title: "context", width: 15, gap: 3, drop: 2 },
	{ key: "cost", title: "cost", width: 6, gap: 2, right: true, drop: 0 },
];
const MIN_TASK = 12;

/** The columns that fit: the lowest-priority ones go first when the task would get too narrow. */
export function columnsFor(inner: number): { columns: readonly Column[]; flex: number } {
	let columns = [...COLUMNS];
	const fixed = () => columns.reduce((sum, c) => sum + c.gap + (c.width === "flex" ? 0 : c.width), 0);
	const order = [...COLUMNS].filter((c) => c.drop > 0).sort((a, b) => b.drop - a.drop);
	for (const victim of order) {
		if (inner - fixed() >= MIN_TASK) break;
		columns = columns.filter((c) => c !== victim);
	}
	return { columns, flex: Math.max(4, inner - fixed()) };
}

function gridRow(cells: Record<string, string>, layout: ReturnType<typeof columnsFor>): string {
	return layout.columns
		.map((c) => {
			const w = c.width === "flex" ? layout.flex : c.width;
			const text = fitTo(cells[c.key] ?? "", w);
			const pad = " ".repeat(Math.max(0, w - visibleWidth(text)));
			return " ".repeat(c.gap) + (c.right ? pad + text : text + pad);
		})
		.join("");
}

export function rosterLines(kit: Kit, workers: readonly Worker[], selected: string | undefined, inner: number, now: number, spin: string): string[] {
	const { paint } = kit;
	const layout = columnsFor(inner);
	const lines = [paint.dim(gridRow(Object.fromEntries(COLUMNS.map((c) => [c.key, c.title])), layout))];
	for (const w of workers) {
		const on = w.key === selected;
		const tone = on ? paint.text : paint.muted;
		const frac = w.contextTokens !== undefined && w.contextWindow ? w.contextTokens / w.contextWindow : undefined;
		lines.push(
			gridRow(
				{
					mark: on ? paint.secondary("›") : "",
					status: statusGlyph(kit, w, spin),
					agent: tone(clean(w.agent)),
					task: (on ? paint.muted : paint.dim)(clean(oneLine(w.task ?? ""))),
					provider: paint.dim(clean(w.provider ?? "")),
					model: tone(clean((w.model ?? "").replace(/^claude-/, ""))),
					effort: paint.dim(clean(w.effort ?? "")),
					time: tone(elapsed(w, now)),
					context: frac === undefined ? "" : `${bar(kit, frac, 10)} ${paint.dim(`${Math.round(frac * 100)}%`.padStart(4))}`,
					cost: w.cost ? (on ? paint.warning : paint.muted)(money(w.cost)) : paint.dim("—"),
				},
				layout,
			),
		);
	}
	return lines;
}

/** The header and the rows that fit in `rows` lines, around the selected one, with "↑ n more" / "↓ n more". */
export function rosterWindow(kit: Kit, workers: readonly Worker[], selected: string | undefined, inner: number, now: number, spin: string, rows: number): string[] {
	const [header, ...all] = rosterLines(kit, workers, selected, inner, now, spin);
	if (all.length + 1 <= rows) return [header!, ...all];
	const room = Math.max(1, rows - 3); // header, and a line each for what is above and below
	const at = Math.max(0, workers.findIndex((w) => w.key === selected));
	const start = Math.max(0, Math.min(at - Math.floor(room / 2), all.length - room));
	const above = start;
	const below = all.length - start - room;
	const more = (n: number, arrow: string) => (n > 0 ? kit.paint.dim(`     ${arrow} ${n} more`) : "");
	return [header!, more(above, "↑"), ...all.slice(start, start + room), more(below, "↓")];
}

/** The selected worker, said once: what it does, what it runs on, what it used. */
export function detailLines(kit: Kit, w: Worker, inner: number, now: number): string[] {
	const { paint } = kit;
	const state =
		w.state === "running" ? paint.accent("running") : w.state === "done" ? paint.success("finished") : w.state === "failed" ? paint.error("failed") : w.state === "stopped" ? paint.warning("stopped") : paint.muted(w.state);
	const where = paint.dim(w.background ? "background · " : "");
	const right = `${where}${state}`;
	const name = paint.text(kit.fx ? `\x1b[1m${clean(w.agent)}\x1b[22m` : clean(w.agent));
	const task = paint.muted(fitTo(clean(oneLine(w.task ?? "")), Math.max(0, inner - visibleWidth(name) - visibleWidth(right) - 4)));
	const line1 = `${name}  ${task}`;
	const runsOn = [
		w.provider || w.model ? `${w.provider ? `${paint.muted(clean(w.provider))}${paint.dim(" / ")}` : ""}${paint.text(clean(w.model ?? "?"))}` : paint.dim("model not reported yet"),
		w.effort ? paint.muted(`thinking ${clean(w.effort)}`) : "",
		w.contextWindow ? paint.dim(`${formatTokens(w.contextWindow)} window`) : "",
	].filter(Boolean);
	const num = (v: number | undefined, label: string) => (v === undefined ? "" : `${paint.text(formatTokens(v))} ${paint.dim(label)}`);
	const facts = [num(w.input, "in"), num(w.output, "out"), num(w.cacheRead, "cached"), num(w.tools, "tools"), num(w.turns, "turns"), paint.text(elapsed(w, now))].filter(Boolean).join("   ");
	const cost = w.cost ? paint.warning(money(w.cost)) : paint.dim("no cost reported");
	return [
		`${line1}${" ".repeat(Math.max(1, inner - visibleWidth(line1) - visibleWidth(right)))}${right}`,
		fitTo(runsOn.join(paint.dim(" · ")), inner),
		`${fitTo(facts, inner - visibleWidth(cost) - 2)}${" ".repeat(Math.max(2, inner - visibleWidth(fitTo(facts, inner - visibleWidth(cost) - 2)) - visibleWidth(cost)))}${cost}`,
	];
}

export interface TranscriptOptions {
	readonly expanded: boolean;
	readonly thinking: boolean;
	readonly spin: string;
}

/** The worker's steps as a story: a note, then what it did (folded), failures always open. */
export function transcriptLines(kit: Kit, w: Worker, steps: readonly Step[] | undefined, error: string | undefined, inner: number, options: TranscriptOptions): string[] {
	const { paint } = kit;
	if (!steps || steps.length === 0) {
		const why = !w.sessionFile
			? "pi-subagents has not reported this agent's session file yet."
			: error
				? `Its session file can't be read (${error}).`
				: isLive(w)
					? "Starting…"
					: "Nothing was recorded.";
		const now = w.now ? [`  ${paint.accent(options.spin)} ${paint.muted(oneLine(verb(w.now.tool)))} ${paint.text(fitTo(oneLine(w.now.target ?? ""), inner - 16))}`] : [];
		return [...now, paint.dim(`  ${why}`)];
	}
	const out: string[] = [];
	for (const group of groupSteps(steps, options.thinking)) {
		if (group.note?.kind === "thinking") {
			const lines = wrap(clean(group.note.text), inner - 4);
			lines.slice(0, 2).forEach((l, i) => {
				const more = i === 1 && lines.length > 2;
				out.push(`  ${paint.dim(i === 0 ? "∴ " : "  ")}${paint.muted(italic(more ? fitTo(`${l} …`, inner - 4) : l))}`);
			});
		}
		if (group.note?.kind === "text") out.push("", ...textLines(kit, clean(group.note.text), inner), "");
		if (group.tools.length === 0) continue;
		if (options.expanded) for (const t of group.tools) out.push(toolLine(kit, t, inner, 4, options.spin));
		else {
			out.push(summaryOf(kit, group.tools, inner, options.spin));
			for (const t of group.tools.filter((x) => x.ok === false)) {
				out.push(toolLine(kit, t, inner, 6, options.spin));
				if (t.error) out.push(`${" ".repeat(12)}${paint.error(fitTo(clean(t.error), inner - 12))}`);
			}
		}
	}
	return out;
}

/**
 * What a worker says, readable: paragraphs wrapped, bullets with a hanging
 * indent, **headings** as headings, code blocks as they are, and its final
 * report (an `acceptance-report` or JSON block with the usual fields) as a summary.
 */
export function textLines(kit: Kit, text: string, inner: number): string[] {
	const { paint } = kit;
	const out: string[] = [];
	const parts = text.split(/^```([^\n]*)\n([\s\S]*?)^```[ \t]*$/m);
	for (let i = 0; i < parts.length; i += 3) {
		for (const raw of (parts[i] ?? "").split("\n")) {
			const line = raw.trimEnd();
			if (!line.trim()) {
				if (out.length > 0 && out[out.length - 1] !== "") out.push("");
				continue;
			}
			const heading = /^\s*(?:#{1,6}\s+|\*\*)(.+?)(?:\*\*)?\s*:?$/.exec(line);
			if (heading && !line.includes(" **") && line.trim().length < 60) {
				out.push(`  ${paint.secondary(heading[1]!.replace(/\*\*/g, ""))}`);
				continue;
			}
			const bullet = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/.exec(line);
			const indent = bullet ? 2 + Math.min(6, bullet[1]!.length) : 2;
			const body = (bullet ? bullet[3]! : line.trim()).replace(/\*\*/g, "");
			wrap(body, inner - indent - (bullet ? 2 : 0)).forEach((l, n) => {
				const lead = bullet ? (n === 0 ? `${paint.dim("•")} ` : "  ") : "";
				out.push(`${" ".repeat(indent)}${lead}${paint.text(l)}`);
			});
		}
		if (i + 2 < parts.length) {
			const info = (parts[i + 1] ?? "").trim();
			const code = parts[i + 2] ?? "";
			const report = reportOf(info, code);
			if (report) out.push(...reportLines(kit, report, inner));
			else for (const l of code.replace(/\n$/, "").split("\n")) out.push(`    ${paint.muted(fitTo(l, inner - 4))}`);
		}
	}
	while (out[out.length - 1] === "") out.pop();
	return out;
}

interface Report {
	criteriaSatisfied?: Array<{ id?: unknown; status?: unknown; evidence?: unknown }>;
	changedFiles?: unknown[];
	testsAddedOrUpdated?: unknown[];
	commandsRun?: Array<{ command?: unknown; result?: unknown; summary?: unknown }>;
	validationOutput?: unknown[];
	residualRisks?: unknown[];
	reviewFindings?: unknown[];
	diffSummary?: unknown;
	manualNotes?: unknown;
}
const REPORT_KEYS = ["criteriaSatisfied", "changedFiles", "testsAddedOrUpdated", "commandsRun", "validationOutput", "residualRisks", "reviewFindings", "diffSummary", "manualNotes"];

function reportOf(info: string, code: string): Report | undefined {
	if (!/^(acceptance-report|json)?$/i.test(info)) return undefined;
	try {
		const data = JSON.parse(code) as Record<string, unknown>;
		if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
		return REPORT_KEYS.filter((k) => k in data).length >= 2 ? (data as Report) : undefined;
	} catch {
		return undefined;
	}
}

/**
 *   Report
 *     ✓ satisfied  Report written to the output path…
 *     ✓ passed     grep/sed read-only inspection · no package files modified
 *     Changed      fleet-inspector-research.md
 *     Risks      • Some line ranges are approximate…
 */
function reportLines(kit: Kit, r: Report, inner: number): string[] {
	const { paint } = kit;
	const LABEL = 13; // "✓ " plus the longest status ("unsatisfied") and a gap
	const out = [`  ${paint.secondary("Report")}`];
	const text = (v: unknown) => (typeof v === "string" ? clean(oneLine(v)) : "");
	const mark = (status: string) => (/^(passed|satisfied|ok|success)/i.test(status) ? paint.success("✓") : /^(failed|unsatisfied|not|error|blocked)/i.test(status) ? paint.error("✗") : paint.dim("•"));
	const row = (label: string, value: string, tone = paint.muted) => out.push(`    ${paint.dim(pad(label, LABEL))}${tone(fitTo(value, inner - 4 - LABEL))}`);
	const list = (label: string, items: unknown[] | undefined, max = 3) => {
		const values = (items ?? []).map(text).filter(Boolean);
		if (values.length === 0) return;
		values.slice(0, max).forEach((v, i) => {
			const lines = wrap(v, inner - 6 - LABEL);
			lines.slice(0, 2).forEach((l, n) => out.push(`    ${paint.dim(pad(i === 0 && n === 0 ? label : "", LABEL))}${n === 0 ? `${paint.dim("•")} ` : "  "}${paint.muted(n === 1 && lines.length > 2 ? fitTo(`${l} …`, inner - 6 - LABEL) : l)}`));
		});
		if (values.length > max) out.push(`    ${" ".repeat(LABEL)}${paint.dim(`+${values.length - max} more`)}`);
	};
	for (const c of r.criteriaSatisfied ?? []) {
		const status = text(c?.status) || "?";
		out.push(`    ${mark(status)} ${paint.muted(pad(status, LABEL - 2))}${paint.muted(fitTo(text(c?.evidence) || text(c?.id), inner - 4 - LABEL))}`);
	}
	for (const c of r.commandsRun ?? []) {
		const status = text(c?.result) || "ran";
		const what = [text(c?.command), text(c?.summary)].filter(Boolean).join(paint.dim(" · "));
		out.push(`    ${mark(status)} ${paint.muted(pad(status, LABEL - 2))}${paint.muted(fitTo(what, inner - 4 - LABEL))}`);
	}
	const files = (r.changedFiles ?? []).map(text).filter(Boolean).map((f) => f.split("/").pop()!);
	if (files.length > 0) row("Changed", files.slice(0, 4).join(", ") + (files.length > 4 ? ` +${files.length - 4}` : ""));
	if (r.testsAddedOrUpdated) row("Tests", r.testsAddedOrUpdated.length > 0 ? r.testsAddedOrUpdated.map(text).join(", ") : "none", r.testsAddedOrUpdated.length > 0 ? paint.muted : paint.dim);
	if (text(r.diffSummary)) row("Diff", text(r.diffSummary));
	list("Checked", r.validationOutput, 2);
	list("Risks", r.residualRisks);
	list("Review", r.reviewFindings, 2);
	if (text(r.manualNotes)) list("Notes", [r.manualNotes], 1);
	return out;
}

interface Group {
	note: Extract<Step, { kind: "thinking" | "text" }> | undefined;
	tools: ToolStep[];
}

/** A note (thinking or text) and the tool calls that follow it. */
export function groupSteps(steps: readonly Step[], thinking: boolean): Group[] {
	const out: Group[] = [];
	let group: Group | undefined;
	for (const s of steps) {
		if (s.kind === "tool") {
			if (!group) out.push((group = { note: undefined, tools: [] }));
			group.tools.push(s);
			continue;
		}
		if (s.kind === "thinking" && !thinking) continue;
		out.push((group = { note: s, tools: [] }));
		if (s.kind === "text") group = undefined; // what it says closes the step
	}
	return out;
}

const NOUN: Record<string, readonly [string, string]> = {
	bash: ["command", "commands"],
	read: ["read", "reads"],
	edit: ["edit", "edits"],
	write: ["write", "writes"],
	grep: ["search", "searches"],
	find: ["search", "searches"],
	ls: ["listing", "listings"],
};
const FILE = /(?:[\w.-]+\/)*([\w.-]+\.(?:[cm]?[jt]sx?|md|json|jsonl|toml|ya?ml|rs|cs|csproj|py|sh|txt|log|html|s?css))\b/g;

/** "▸ 4 commands  extension-api.md, configuration.md, fleet.js              ✓" */
function summaryOf(kit: Kit, tools: readonly ToolStep[], inner: number, spin: string): string {
	const { paint } = kit;
	const counts = new Map<string, number>();
	for (const t of tools) counts.set(t.name, (counts.get(t.name) ?? 0) + 1);
	const label = [...counts].map(([name, n]) => `${n} ${(NOUN[name] ?? [name, name])[n === 1 ? 0 : 1]}`).join(", ");
	const files = new Map<string, string>(); // full path -> its name; the same name twice shows "name ×2"
	for (const t of tools) for (const [full, name] of filesOf(t)) files.set(full, name);
	const named = new Map<string, number>();
	for (const name of files.values()) named.set(name, (named.get(name) ?? 0) + 1);
	const list = [...named].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n));
	const shown = list.slice(0, 3).join(", ") + (list.length > 3 ? ` +${list.length - 3}` : "");
	const failed = tools.filter((t) => t.ok === false).length;
	const running = tools.some((t) => t.ok === undefined);
	const mark = running ? paint.accent(spin) : failed ? paint.error("✗") : paint.success("✓");
	const result = running ? paint.accent("running") : failed ? paint.error(`${failed} failed`) : "";
	const head = `    ${paint.dim("▸")} ${paint.muted(label)}  `;
	const room = Math.max(0, inner - visibleWidth(head) - RESULT_WIDTH);
	return `${head}${pad(paint.dim(fitTo(oneLine(shown), room)), room)}${padLeft(result, RESULT_WIDTH - 3)}  ${mark}`;
}

/** "bash  cargo test --manifest-path launcher/Cargo.toml        140 lines  ✗" */
function toolLine(kit: Kit, t: ToolStep, inner: number, indent: number, spin: string): string {
	const { paint } = kit;
	const mark = t.ok === undefined ? paint.accent(spin) : t.ok ? paint.success("✓") : paint.error("✗");
	const result = t.ok === undefined ? paint.accent("running") : paint.dim(`${t.lines ?? 0} lines`);
	const name = paint.dim(pad(fitTo(t.name, 6), 6));
	const room = Math.max(0, inner - indent - 6 - RESULT_WIDTH);
	return `${" ".repeat(indent)}${name}${pad(paint.muted(fitTo(oneLine(targetOf(t.name, t.args) ?? ""), room - 1)), room)}${padLeft(result, RESULT_WIDTH - 3)}  ${mark}`;
}

function filesOf(t: ToolStep): Array<[string, string]> {
	const target = targetOf(t.name, t.args);
	if (!target) return [];
	if (t.name !== "bash") return [[target, target.split("/").pop() ?? target]];
	return [...target.matchAll(FILE)].map((m) => [m[0], m[1]!]);
}

function statusGlyph(kit: Kit, w: Worker, spin: string): string {
	const ascii = kit.iconSet === "ascii";
	switch (w.state) {
		case "running":
			return kit.paint.accent(spin);
		case "queued":
			return kit.paint.dim(ascii ? "." : "·");
		case "paused":
			return kit.paint.warning(ascii ? "=" : "‖");
		case "done":
			return kit.paint.success(ascii ? "+" : "✓");
		case "failed":
			return kit.paint.error(ascii ? "x" : "✗");
		case "stopped":
			return kit.paint.warning(ascii ? "-" : "■");
	}
}

/** Context fill: grey, amber above 70%, red above 85%. */
function bar(kit: Kit, frac: number, width: number): string {
	const n = Math.min(width, Math.max(frac > 0 ? 1 : 0, Math.round(frac * width)));
	const full = kit.lines.meterFull;
	const paint = frac > 0.85 ? kit.paint.error : frac > 0.7 ? kit.paint.warning : kit.paint.muted;
	return paint(full.repeat(n)) + kit.paint.separator(kit.lines.meterEmpty.repeat(width - n));
}

function verb(tool: string): string {
	return ({ bash: "running", read: "reading", edit: "editing", write: "writing", grep: "searching", find: "finding" } as Record<string, string>)[tool] ?? tool;
}

function elapsed(w: Worker, now: number): string {
	if (w.startedAt === undefined) return "";
	return formatClock(Math.max(0, (w.endedAt ?? now) - w.startedAt));
}

function money(n: number): string {
	return n >= 100 ? `$${Math.round(n)}` : `$${n.toFixed(2)}`;
}

/** Drops terminal control codes from text a worker wrote, so it can't move the cursor or recolour the screen. */
export const clean = stripControl;

function italic(text: string): string {
	return `\x1b[3m${text}\x1b[23m`;
}

function fitTo(text: string, width: number): string {
	if (width <= 0) return "";
	return visibleWidth(text) > width ? truncateToWidth(text, width, "…") : text;
}

function pad(text: string, width: number): string {
	return text + " ".repeat(Math.max(0, width - visibleWidth(text)));
}

function padLeft(text: string, width: number): string {
	return " ".repeat(Math.max(0, width - visibleWidth(text))) + text;
}

function wrap(text: string, width: number): string[] {
	const out: string[] = [];
	for (const para of text.split("\n")) {
		let line = "";
		for (const word of para.split(/\s+/)) {
			if (!word) continue;
			const w = visibleWidth(word);
			if (line && visibleWidth(line) + 1 + w > width) {
				out.push(line);
				line = "";
			}
			line = line ? `${line} ${word}` : w > width ? fitTo(word, width) : word;
		}
		if (line) out.push(line);
	}
	return out;
}
