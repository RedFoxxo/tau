// Footer: two rows with a clear job each, then other extensions' statuses.
//
//    ~/Repos/SBP-RDA ·  develop                                 $0.12 ·  3:17
//    Ready                         ████░░░░░░░░│░░░░░ 2% · 23k of 1M
//
//   ⏵ bg 3 stopped
//
// Row 1: where you are · what it costs (cost, prompt-cache time left).
// Row 2: what Tau is doing (Ready / Working / Compacting) · how full the context is.
// Tokens, cache hit and last-reply details are opt-in in /tau.
//
// Speed: render() returns the previous array (same reference) unless an input
// changed, so pi skips the footer entirely on most frames.

import type { Theme } from "@earendil-works/pi-coding-agent";
import type { TauConfig } from "../core/config.ts";
import { CACHE_WARN_MS, cacheState, type CacheState } from "../core/cache.ts";
import { barCells } from "../core/context.ts";
import { formatClock, formatCost, formatDuration, formatTokens, shortenPath, type Level } from "../core/format.ts";
import { layoutResponsive, layoutRow, type Measure, type Segment } from "../core/layout.ts";
import type { Perf } from "../core/perf.ts";
import { getKit, type Kit } from "./design.ts";
import type { ContextSnapshot, LiveState } from "./state.ts";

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
	/** Wall-clock time (Date.now), for the cache countdown. */
	readonly wallNow: () => number;
}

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
		const activity = activityOf(state, this.deps.now());
		const second = activity.kind === "ready" ? -1 : Math.floor(activity.elapsedMs / 1_000);
		const cache = config.footer.cacheTimer ? cacheState(state.cacheClock, this.deps.wallNow()) : undefined;
		const cacheSecond = cache?.kind === "warm" ? Math.ceil(cache.remainingMs / 1_000) : cache ? -1 : -2;
		const kit = getKit(this.theme, config.preset, config.icons);
		const frame = activity.kind === "ready" || !config.footer.timer ? -1 : Math.floor(this.deps.now() / kit.spinner.intervalMs) % kit.spinner.frames.length;
		const key = `${state.version}|${width}|${branch}|${second}|${frame}|${cacheSecond}|${config.preset}|${config.icons}|${statuses}`;
		if (key === this.cacheKey) {
			perf.hit("footer");
			return this.cached;
		}
		this.cacheKey = key;
		this.cached = perf.time("footer", () => this.build(width, config, branch, activity, frame, cache));
		return this.cached;
	}

	invalidate(): void {
		this.cacheKey = "";
	}

	private build(width: number, config: TauConfig, branch: string, activity: Activity, frame: number, cache: CacheState | undefined): string[] {
		const { state, measure } = this.deps;
		const kit = getKit(this.theme, config.preset, config.icons);
		const { paint } = kit;
		const f = config.footer;
		const rowOptions = { width: Math.max(0, width - 1), separator: SEP, paintSeparator: paint.dim, measure };
		const groups: string[][] = [];

		// Row 1 · where you are (left) and what it costs (right).
		const place: Segment[] = [];
		if (f.cwd && state.cwd) {
			const path = shortenPath(state.cwd, this.deps.home, Math.max(MIN_PATH, Math.floor(width / 3)));
			place.push(seg(`${kit.icons.cwd}${kit.iconGap}${path}`, 2, kit.fx ? paint.text : paint.muted));
		}
		if (f.branch && branch) place.push(seg(`${kit.icons.branch}${kit.iconGap}${branch}`, 4, kit.fx ? paint.secondary : paint.accent));
		if (f.session && state.sessionName) place.push(seg(state.sessionName, 7, paint.dim));
		const spend: Segment[] = [];
		if (f.model && state.modelId) {
			spend.push(seg(state.modelProvider ? `${state.modelProvider} / ${state.modelId}` : state.modelId, 6, paint.accent));
		}
		if (f.cost && state.ledger.cost > 0) spend.push(seg(formatCost(state.ledger.cost), 5, kit.fx ? paint.warning : paint.muted));
		if (cache) spend.push(cacheSegment(kit, cache));

		// Row 2 · what Tau is doing (left) and how full the context is (right).
		const doing: Segment[] = [];
		if (f.timer) doing.push(activitySegment(kit, activity, frame));
		const context: Segment[] = f.context && state.context ? contextSegments(kit, state.context, state.compactionAt, width) : [];

		// Narrow terminals drop details first; essentials move to a row of their own.
		const main = [
			...layoutResponsive(place, spend, rowOptions, ESSENTIAL),
			...layoutResponsive(doing, context, rowOptions, ESSENTIAL),
		].filter((row) => row.trim().length > 0);
		if (main.length > 0) groups.push(main);

		// Details (opt-in in /tau): tokens, cache hit, last reply.
		const usage: Segment[] = [];
		const l = state.ledger;
		if (f.tokens && (l.input > 0 || l.output > 0)) {
			usage.push(seg(`in ${formatTokens(l.input + l.cacheRead + l.cacheWrite)}`, 5, paint.muted));
			usage.push(seg(`out ${formatTokens(l.output)}`, 5, paint.muted));
		}
		if (f.cache && l.lastCacheHit !== null) usage.push(seg(`cached ${Math.round(l.lastCacheHit * 100)}%`, 8, paint.dim));
		const run: Segment[] = [];
		if (f.lastRun && state.lastRun && activity.kind === "ready") {
			const r = state.lastRun;
			run.push(seg(`last reply ${formatDuration(r.durationMs)}`, 6, paint.muted));
			if (r.ttftMs !== null) run.push(seg(`first word ${formatDuration(r.ttftMs)}`, 9, paint.dim));
			if (r.tps !== null) run.push(seg(`${Math.round(r.tps)} tok/s`, 9, paint.dim));
			if (r.stalls > 0) run.push(seg(`${r.stalls} stall${r.stalls > 1 ? "s" : ""} ${formatDuration(r.stallMs)}`, 9, paint.warning));
		}
		if (usage.length > 0 || run.length > 0) groups.push([layoutRow(usage, run, rowOptions)]);

		// What other extensions report (background tasks, subagents, …).
		const bottom: Segment[] = [];
		if (f.statuses) {
			const statuses = bottom;
			let priority = 10;
			for (const [key, text] of this.deps.footerData.getExtensionStatuses()) {
				if (f.cacheTimer && DUPLICATE_STATUSES.has(key)) continue;
				const clean = text.replace(/[\r\n]+/g, " ").trim();
				if (clean) statuses.push(seg(clean, priority++, identity));
			}
		}
		if (bottom.length > 0) groups.push([layoutRow(bottom, [], { ...rowOptions, separator: "   " })]);

		// A blank line between groups so rows don't run together.
		return groups.flatMap((group, i) => [...(i > 0 ? [""] : []), ...group.map((row) => ` ${row}`)]);
	}
}

type Activity = { kind: "ready" } | { kind: "working" | "compacting"; elapsedMs: number };

function activityOf(state: LiveState, now: number): Activity {
	if (state.compactingSince !== null) return { kind: "compacting", elapsedMs: now - state.compactingSince };
	if (state.runStartedAt !== null) return { kind: "working", elapsedMs: now - state.runStartedAt };
	return { kind: "ready" };
}

/**
 *  Ready (green check, calm grey word)
 * ⣸ Working 0:12 · esc to stop (gradient spinner, accent word)
 * ⣸ Compacting 0:03 (amber)
 */
function activitySegment(kit: Kit, activity: Activity, frame: number): Segment {
	const { paint, spinner, icons, iconGap } = kit;
	if (activity.kind === "ready") {
		const text = `${icons.ready}${iconGap}Ready`;
		return { text, priority: 0, paint: () => paint.success(icons.ready) + iconGap + paint.muted("Ready") };
	}
	const glyph = spinner.plain[frame] ?? spinner.plain[0] ?? "*";
	const styled = spinner.frames[frame] ?? glyph;
	const label = activity.kind === "working" ? "Working" : "Compacting";
	const clock = formatClock(activity.elapsedMs);
	const hint = activity.kind === "working" ? " · esc to stop" : "";
	const text = `${glyph} ${label} ${clock}${hint}`;
	const tone = activity.kind === "working" ? paint.accent : paint.warning;
	return {
		text,
		priority: 0,
		paint: (t) => (t === text ? `${styled} ${tone(label)} ${paint.muted(clock)}${paint.dim(hint)}` : tone(t)),
	};
}

/** Statuses Tau already shows itself: timestamp-pi's cache countdown. */
const DUPLICATE_STATUSES = new Set(["cache-timestamp-pi"]);

/** ⧗ 4:12 (mint) · ⧗ 0:42 (amber, under a minute) · ⧗ expired (pink): time left on the prompt cache. */
function cacheSegment(kit: Kit, cache: CacheState): Segment {
	const { paint, icons, iconGap } = kit;
	if (cache.kind === "expired") return seg(`${icons.latency}${iconGap}expired`, 3, paint.error);
	const tone = cache.remainingMs <= CACHE_WARN_MS ? paint.warning : paint.success;
	return seg(`${icons.latency}${iconGap}${formatClock(cache.remainingMs + 999)}`, 3, tone);
}

const SEP = " · ";
/** Segments at or below this priority are never dropped: bar, folder, cache. */
const ESSENTIAL = 3;
const MIN_PATH = 12;
const BAR_MIN = 10;
const BAR_MAX = 32;
/** Track cells kept after the compaction marker. */
const MARKER_END_GAP = 2;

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

/**
 * ████░░░░░░░│░░░ 42% · 420k of 1M
 * The amber │ marks where compaction triggers. Two segments, so narrow
 * terminals drop the token counts before the bar.
 */
function contextSegments(kit: Kit, context: ContextSnapshot, compactionAt: number | undefined, width: number): Segment[] {
	const { paint, fx } = kit;
	const percent = context.percent ?? 0;
	const ratio = context.tokens !== null && compactionAt ? context.tokens / compactionAt : percent / 100;
	const level: Level = ratio >= 1 ? "high" : ratio >= 0.8 ? "warn" : "ok";
	const levelPaint = paint.level(level);

	const cells = Math.max(BAR_MIN, Math.min(BAR_MAX, Math.floor(width / 5)));
	// The marker always shows, but keeps track cells after it so it never looks like an end cap.
	const marker = compactionAt && context.window > 0 ? (compactionAt / context.window) * 100 : undefined;
	const layout = barCells(percent, cells, marker, MARKER_END_GAP);
	const glyph = (c: string) => (c === "full" ? "█" : c === "half" ? "▌" : c === "marker" ? "│" : "░");
	const barText = layout.map(glyph).join("");
	const pct = context.percent === null ? "?" : `${Math.round(context.percent)}%`;
	const full = `${barText} ${pct}`;

	const filled = layout.filter((c) => c === "full" || c === "half").length;
	const ramp = fx ? fx.ramp(Math.max(1, filled), fx.palette.mint, levelEnd(kit, level)) : undefined;
	const track = fx ? (t: string) => fx.fg(fx.palette.track, t) : paint.dim;
	const mark = fx ? (t: string) => fx.fg(fx.palette.amber, t) : paint.warning;
	const paintBar = () => {
		let out = "";
		let i = 0;
		for (const c of layout) {
			const g = glyph(c);
			if (c === "marker") out += mark(g);
			else if (c === "empty") out += track(g);
			else out += fx && ramp ? fx.paintRamp(g, ramp, i++) : levelPaint(g);
		}
		return out;
	};

	const used = context.tokens === null ? "?" : formatTokens(context.tokens);
	const segments: Segment[] = [
		{ text: full, priority: 1, paint: (t) => (t === full ? paintBar() + " " + levelPaint(pct) : levelPaint(t)) },
		seg(`${used} of ${formatTokens(context.window)}`, 6, paint.muted),
	];
	return segments;
}

function levelEnd(kit: Kit, level: Level) {
	const p = kit.fx!.palette;
	return level === "ok" ? p.cyan : level === "warn" ? p.amber : p.pink;
}
