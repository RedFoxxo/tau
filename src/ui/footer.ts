// Footer: one row of session facts, plus a second row for extension statuses and
// the last run's telemetry when there is something to show.
//
// Speed: render() returns the previous array (same reference) unless an input
// changed, so pi skips the footer entirely on most frames.

import type { Theme } from "@earendil-works/pi-coding-agent";
import type { TauConfig } from "../core/config.ts";
import { contextLevel, formatClock, formatCost, formatDuration, formatTokens, meter, shortenPath, smoothMeter } from "../core/format.ts";
import { layoutRow, type Measure, type Segment } from "../core/layout.ts";
import type { Perf } from "../core/perf.ts";
import { getKit, type Kit, type ThinkingLevel } from "./design.ts";
import { PILL_LEFT, PILL_RIGHT } from "./fx.ts";
import type { LiveState } from "./state.ts";

export interface FooterData {
	getGitBranch(): string | null;
	getExtensionStatuses(): ReadonlyMap<string, string>;
}

export interface FooterDeps {
	readonly state: LiveState;
	readonly config: () => TauConfig;
	readonly footerData: FooterData;
	readonly measure: Measure;
	readonly perf: Perf;
	readonly home: string | undefined;
	readonly now: () => number;
}

const METER_CELLS = 8;

export class TauFooter {
	private cacheKey = "";
	private cached: string[] = [];

	private readonly theme: Theme;
	private readonly deps: FooterDeps;

	constructor(theme: Theme, deps: FooterDeps) {
		this.theme = theme;
		this.deps = deps;
	}

	render(width: number): string[] {
		const { state, footerData, perf } = this.deps;
		const config = this.deps.config();
		const branch = config.footer.branch ? (footerData.getGitBranch() ?? "") : "";
		const statuses = config.footer.statuses ? statusSignature(footerData.getExtensionStatuses()) : "";
		const second = state.runStartedAt !== null && config.footer.timer ? Math.floor((this.deps.now() - state.runStartedAt) / 1_000) : -1;
		const key = `${state.version}|${width}|${branch}|${second}|${config.preset}|${config.icons}|${statuses}`;
		if (key === this.cacheKey) {
			perf.hit("footer");
			return this.cached;
		}
		this.cacheKey = key;
		this.cached = perf.time("footer", () => this.build(width, config, branch, second));
		return this.cached;
	}

	invalidate(): void {
		this.cacheKey = "";
	}

	private build(width: number, config: TauConfig, branch: string, elapsedSeconds: number): string[] {
		const { state, measure } = this.deps;
		const kit = getKit(this.theme, config.preset, config.icons);
		const { icons, paint } = kit;
		const f = config.footer;
		const rowOptions = { width, separator: kit.lines.separator, paintSeparator: paint.separator, measure };

		// Row 1, left: where you are.
		const left: Segment[] = [];
		if (f.cwd && state.cwd) left.push(cwdSegment(kit, shortenPath(state.cwd, this.deps.home)));
		if (f.branch && branch) left.push(seg(`${icons.branch} ${branch}`, 4, kit.fx ? paint.secondary : paint.muted));
		if (f.session && state.sessionName) left.push(seg(`${icons.session} ${state.sessionName}`, 6, paint.dim));

		// Row 1, right: what it costs and how full the context is.
		const right: Segment[] = [];
		if (f.timer && elapsedSeconds >= 0) right.push(seg(`${icons.timer} ${formatClock(elapsedSeconds * 1_000)}`, 0, paint.accent));
		if (f.model && state.modelId) right.push(modelSegment(kit, state.modelId, state.thinking));
		if (f.context && state.context) right.push(contextSegment(kit, state.context.percent));
		if (f.tokens && (state.ledger.input > 0 || state.ledger.output > 0)) {
			right.push(
				seg(`${icons.up}${formatTokens(state.ledger.input + state.ledger.cacheRead + state.ledger.cacheWrite)} ${icons.down}${formatTokens(state.ledger.output)}`, 5, paint.muted),
			);
		}
		if (f.cache && state.ledger.lastCacheHit !== null) {
			right.push(seg(`${icons.cache} ${Math.round(state.ledger.lastCacheHit * 100)}%`, 7, paint.dim));
		}
		if (f.cost && state.ledger.cost > 0) {
			right.push(seg(formatCost(state.ledger.cost), 5, kit.fx ? paint.warning : paint.muted));
		}

		const rows = [layoutRow(left, right, rowOptions)];

		// Row 2: extension statuses on the left, last run on the right.
		const statusSegs: Segment[] = [];
		if (f.statuses) {
			let priority = 10;
			for (const text of this.deps.footerData.getExtensionStatuses().values()) {
				const clean = text.replace(/[\r\n]+/g, " ").trim();
				if (clean) statusSegs.push(seg(clean, priority++, identity));
			}
		}
		const runSegs: Segment[] = [];
		if (f.lastRun && state.lastRun && state.runStartedAt === null) runSegs.push(...runSegments(kit, state.lastRun));
		if (statusSegs.length > 0 || runSegs.length > 0) rows.push(layoutRow(statusSegs, runSegs, rowOptions));

		return rows;
	}
}

function seg(text: string, priority: number, paint: (t: string) => string): Segment {
	return { text, priority, paint };
}

function identity(text: string): string {
	return text;
}

function statusSignature(statuses: ReadonlyMap<string, string>): string {
	let sig = "";
	for (const [k, v] of statuses) sig += `${k}\u0000${v}\u0001`;
	return sig;
}

function modelSegment(kit: Kit, modelId: string, thinking: ThinkingLevel): Segment {
	const { icons, paint } = kit;
	const showThinking = thinking !== "off";
	const head = kit.chip ? ` ${modelId} ` : `${icons.model} ${modelId}`;
	const tail = showThinking ? ` ${icons.thinking} ${thinking}` : "";
	const full = head + tail;
	return {
		text: full,
		priority: 1,
		paint: (text) =>
			text === full
				? paint.chip(head) + (showThinking ? paint.thinking(thinking)(tail) : "")
				: paint.accent(text),
	};
}

function cwdSegment(kit: Kit, path: string): Segment {
	const { icons, paint, fx } = kit;
	if (!fx) return seg(`${icons.cwd} ${path}`, 3, paint.muted);
	const inner = ` ${icons.cwd} ${path} `;
	const full = PILL_LEFT + inner + PILL_RIGHT;
	return { text: full, priority: 3, paint: (text) => (text === full ? fx.pill(inner) : paint.muted(text)) };
}

function contextSegment(kit: Kit, percent: number | null): Segment {
	const { icons, paint, lines, fx } = kit;
	if (percent === null) return seg(`${icons.context} ?`, 2, paint.dim);
	const level = contextLevel(percent);
	const levelPaint = paint.level(level);
	const prefix = `${icons.context} `;
	const label = ` ${Math.round(percent)}%`;

	if (fx && lines.meterHalf) {
		// Smooth meter: half-cell precision, filled part fades from mint into the level colour.
		const { full: fullCells, half } = smoothMeter(percent, METER_CELLS);
		const filled = lines.meterFull.repeat(fullCells) + (half ? lines.meterHalf : "");
		const rest = lines.meterEmpty.repeat(METER_CELLS - fullCells - (half ? 1 : 0));
		const full = prefix + filled + rest + label;
		const end = level === "ok" ? fx.palette.cyan : level === "warn" ? fx.palette.amber : fx.palette.pink;
		return {
			text: full,
			priority: 2,
			paint: (text) =>
				text === full
					? paint.muted(prefix) +
						(filled ? fx.gradient(filled, fx.palette.mint, end) : "") +
						fx.fg(fx.palette.track, rest) +
						levelPaint(label)
					: levelPaint(text),
		};
	}

	const { filled, rest } = meter(percent, METER_CELLS, lines.meterFull, lines.meterEmpty);
	const full = prefix + filled + rest + label;
	return {
		text: full,
		priority: 2,
		paint: (text) =>
			text === full ? paint.muted(prefix) + levelPaint(filled) + paint.dim(rest) + levelPaint(label) : levelPaint(text),
	};
}

function runSegments(kit: Kit, run: NonNullable<LiveState["lastRun"]>): Segment[] {
	const { icons, paint } = kit;
	const out: Segment[] = [];
	if (run.tps !== null) out.push(seg(`${icons.speed} ${run.tps.toFixed(1)} tok/s`, 8, paint.dim));
	if (run.ttftMs !== null) out.push(seg(`${icons.latency} ${formatDuration(run.ttftMs)}`, 9, paint.dim));
	out.push(seg(`${icons.done} ${formatDuration(run.durationMs)}`, 8, kit.fx ? paint.success : paint.dim));
	if (run.stalls > 0) out.push(seg(`${icons.stall} ${run.stalls}× ${formatDuration(run.stallMs)}`, 9, paint.warning));
	return out;
}
