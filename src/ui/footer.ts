// Footer: always exactly two rows, so the editor box above never moves.
// Anything that comes and goes (statuses, tasks, agents) lives in the dock
// above the box instead.
//
//    ~/Repos/SBP-RDA ·  develop                                 $0.12 ·  3:17
//    Ready                         ████░░░░░░░░│░░░░░ 2% · 23k/1M
//
// Row 1: where you are · what it costs (cost, prompt-cache time left).
// Row 2: what Tau is doing (Ready / Working / Compacting) · how full the context is.
// Tokens, cache hit and last-reply details are opt-in in /tau (an extra row).
//
// Speed: render() returns the previous array (same reference) unless an input
// changed, so pi skips the footer entirely on most frames.

import type { Theme } from "@earendil-works/pi-coding-agent";
import type { TauConfig } from "../core/config.ts";
import { CACHE_WARN_MS, cacheState, type CacheState } from "../core/cache.ts";
import { limitsText } from "../integrations/limits.ts";
import { formatClock, formatCost, formatDuration, formatTokens, shortenPath, type Level } from "../core/format.ts";
import { layoutResponsive, layoutRow, type Measure, type Segment } from "../core/layout.ts";
import type { Perf } from "../core/perf.ts";
import { slimBar } from "./bar.ts";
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
		const activity = activityOf(state, this.deps.now());
		const second = activity.kind === "ready" || activity.kind === "waiting" ? -1 : Math.floor(activity.elapsedMs / 1_000);
		const cache = config.footer.cacheTimer ? cacheState(state.cacheClock, this.deps.wallNow()) : undefined;
		const cacheSecond = cache?.kind === "warm" ? Math.ceil(cache.remainingMs / 1_000) : cache ? -1 : -2;
		const kit = getKit(this.theme, config.preset, config.icons);
		const frame =
			activity.kind === "ready" || !config.footer.timer
				? -1
				: activity.kind === "waiting"
					? kit.fx
						? Math.floor(this.deps.now() / WAIT_TICK_MS)
						: -1
					: Math.floor(this.deps.now() / kit.spinner.intervalMs);
		const armed = activity.kind === "working" && this.deps.wallNow() < state.escArmedUntil;
		// The "↻h:mm" countdown of a nearly full limit window moves by the minute.
		const minute = state.limits?.windows.some((w) => w.used >= 80) ? Math.floor(this.deps.wallNow() / 60_000) : -1;
		const key = `${state.version}|${width}|${branch}|${second}|${frame}|${armed}|${cacheSecond}|${minute}|${config.preset}|${config.icons}`;
		if (key === this.cacheKey) {
			perf.hit("footer");
			return this.cached;
		}
		this.cacheKey = key;
		this.cached = perf.time("footer", () => this.build(width, config, branch, activity, frame, cache, armed));
		return this.cached;
	}

	invalidate(): void {
		this.cacheKey = "";
	}

	private build(
		width: number,
		config: TauConfig,
		branch: string,
		activity: Activity,
		frame: number,
		cache: CacheState | undefined,
		armed: boolean,
	): string[] {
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
			place.push(seg(`${kit.icons.cwd}${kit.gap(kit.icons.cwd)}${path}`, 2, paint.muted));
		}
		if (f.branch && branch) place.push(seg(`${kit.icons.branch}${kit.gap(kit.icons.branch)}${branch}`, 4, paint.muted));
		if (f.session && state.sessionName) place.push(seg(state.sessionName, 7, paint.dim));
		const spend: Segment[] = [];
		if (f.model && state.modelId) {
			spend.push(seg(state.modelProvider ? `${state.modelProvider} / ${state.modelId}` : state.modelId, 6, paint.accent));
		}
		// Subscription limits first, then what it costs, then the cache.
		if (state.limits && state.limits.windows.length > 0) {
			const styled = limitsText(kit, state.limits, this.deps.wallNow());
			const text = styled.replace(/\x1b\[[0-9;]*m/g, "");
			spend.push({ text, priority: 4, paint: (t) => (t === text ? styled : paint.muted(t)) });
		}
		if (f.cost && state.ledger.cost > 0) spend.push(seg(formatCost(state.ledger.cost), 5, paint.muted));
		if (cache) spend.push(cacheSegment(kit, cache));

		// Row 2 · what Tau is doing (left) and how full the context is (right).
		const doing: Segment[] = [];
		if (f.timer) doing.push(activitySegment(kit, activity, frame, config.editor.doubleEscape, armed));
		doing.push(...recapSegments(kit, state.recap));
		const context: Segment[] = f.context && state.context ? contextSegments(kit, state.context, state.compactionAt, width) : [];

		// Narrow terminals drop details first; essentials move to a row of their own.
		const main = [
			// Row 1 splits before dropping: a long path or branch pushes limits, cost and cache to a row of their own.
			...layoutResponsive(place, spend, rowOptions, ESSENTIAL, true),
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

		// A blank line between groups so rows don't run together.
		return groups.flatMap((group, i) => [...(i > 0 ? [""] : []), ...group.map((row) => ` ${row}`)]);
	}
}

/** Frames for one cyan → violet → cyan drift of the working comet (2.4 s at 80 ms). */
const COMET_DRIFT = 30;

/**
 * While waiting, the footer redraws this often. Every redraw re-renders the whole screen
 * tree, so it stays slow: 12 frames still make a smooth enough 3 s breath for a quiet dot.
 */
export const WAIT_TICK_MS = 250;
/** One slow breath of the waiting dot, in WAIT_TICK_MS frames (3 s). */
const WAIT_BREATH = 12;
/** Shades in one breath, more than its steps need, so no step is skipped or doubled. */
const WAIT_SHADES = 32;

type Activity = { kind: "ready" } | { kind: "waiting" } | { kind: "working" | "compacting"; elapsedMs: number };

function activityOf(state: LiveState, now: number): Activity {
	if (state.compactingSince !== null) return { kind: "compacting", elapsedMs: now - state.compactingSince };
	if (state.runStartedAt !== null) return { kind: "working", elapsedMs: now - state.runStartedAt };
	// Idle, but helpers will report back (dev servers run on purpose, so they don't count).
	if (state.recap.agents > 0 || state.recap.jobs > 0) return { kind: "waiting" };
	return { kind: "ready" };
}

/**  2 agents ·  1 task: how much background work is running (details in the dock above). */
function recapSegments(kit: Kit, recap: LiveState["recap"]): Segment[] {
	const { icons, gap, paint } = kit;
	const out: Segment[] = [];
	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
	// Essential (priority 3): narrow terminals drop token numbers first, never what is running.
	if (recap.agents > 0) out.push(seg(`${icons.agent}${gap(icons.agent)}${plural(recap.agents, "agent")}`, 3, paint.muted));
	if (recap.jobs > 0) out.push(seg(`${icons.running}${gap(icons.running)}${plural(recap.jobs, "job")}`, 3, paint.muted));
	if (recap.services > 0) out.push(seg(`${icons.todoActive}${gap(icons.todoActive)}${plural(recap.services, "server")}`, 3, paint.muted));
	return out;
}

/**
 * ●  Ready                                 calm: a green dot, a grey word
 * ●  Waiting · 2 agents                    idle, helpers running: the dot breathes dim ↔ violet
 * ⠋⠁ Working 0:12                         a braille comet chases round, light sweeps across "Working"
 * ⠋⠁ Working 0:12 · esc again to stop      only after the first Esc (amber)
 * ⠋⠁ Compacting 0:03                       the same motion in amber
 *
 * Ready is still; anything busy spins, so the two read apart at a glance. The
 * glyph is followed by the folder icon's gap so the word lines up under the
 * path in row 1.
 */
function activitySegment(kit: Kit, activity: Activity, frame: number, doubleEscape: boolean, armed: boolean): Segment {
	const { paint, spinner, icons, gap, fx } = kit;
	const dot = icons.status;
	const space = gap(icons.cwd);
	if (activity.kind === "ready") {
		const text = `${dot}${space}Ready`;
		return { text, priority: 0, paint: () => paint.success(dot) + space + paint.muted("Ready") };
	}
	if (activity.kind === "waiting") {
		const text = `${dot}${space}Waiting`;
		const breath = fx ? fx.pulse(dot, frame, fx.palette.track, fx.palette.violet, WAIT_BREATH, WAIT_SHADES) : paint.secondary(dot);
		return { text, priority: 0, paint: () => breath + space + paint.muted("Waiting") };
	}
	const working = activity.kind === "working";
	const label = working ? "Working" : "Compacting";
	const clock = formatClock(activity.elapsedMs);
	// No standing hint: only after the first Esc (when a second one is needed) say so.
	const hint = working && armed && doubleEscape ? " · esc again to stop" : "";
	const hintPaint = armed ? paint.warning : paint.dim;

	const index = ((frame % spinner.frames.length) + spinner.frames.length) % spinner.frames.length;
	const glyph = spinner.plain[index] ?? "*";
	// A wider spinner takes some of the gap, so the word still starts under the path.
	const pad = " ".repeat(Math.max(1, 1 + space.length - Array.from(glyph).length));
	if (fx) {
		const p = fx.palette;
		const [base, peak] = working ? [p.cyan, p.glow] : [p.amber, p.glow];
		const text = `${glyph}${pad}${label} ${clock}${hint}`;
		return {
			text,
			priority: 0,
			// The comet's colour drifts slowly (not per frame), so the spin stays smooth.
			paint: (t) =>
				t === text
					? `${fx.pulse(glyph, frame, working ? p.violet : p.pink, base, COMET_DRIFT)}${pad}${fx.shimmer(label, frame, base, peak)} ${paint.muted(clock)}${hintPaint(hint)}`
					: paint.accent(t),
		};
	}
	const styled = spinner.frames[index] ?? glyph;
	const text = `${glyph}${pad}${label} ${clock}${hint}`;
	const tone = working ? paint.accent : paint.warning;
	return { text, priority: 0, paint: (t) => (t === text ? `${styled}${pad}${tone(label)} ${paint.muted(clock)}${hintPaint(hint)}` : tone(t)) };
}

/**
 *  4:12  the prompt cache is warm (grey flame; amber in its last minute)
 * 󰜗 cold  it expired: the next request pays full price (grey snowflake)
 */
function cacheSegment(kit: Kit, cache: CacheState): Segment {
	const { paint, icons, gap } = kit;
	if (cache.kind === "expired") {
		const text = `${icons.cacheCold}${gap(icons.cacheCold)}cold`;
		return { text, priority: 3, paint: (t) => (t === text ? paint.muted(icons.cacheCold) + gap(icons.cacheCold) + paint.muted("cold") : paint.muted(t)) };
	}
	const urgent = cache.remainingMs <= CACHE_WARN_MS;
	const time = formatClock(cache.remainingMs + 999);
	const text = `${icons.cacheWarm}${gap(icons.cacheWarm)}${time}`;
	const flame = urgent ? paint.warning : paint.muted;
	return {
		text,
		priority: 3,
		paint: (t) => (t === text ? flame(icons.cacheWarm) + gap(icons.cacheWarm) + (urgent ? paint.warning : paint.muted)(time) : flame(t)),
	};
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


/**
 * ████░░░░░░░│░░░ 42% · 420k/1M
 * The amber │ marks where compaction triggers. Two segments, so narrow
 * terminals drop the token counts before the bar.
 */
function contextSegments(kit: Kit, context: ContextSnapshot, compactionAt: number | undefined, width: number): Segment[] {
	const { paint } = kit;
	const percent = context.percent ?? 0;
	const ratio = context.tokens !== null && compactionAt ? context.tokens / compactionAt : percent / 100;
	const level: Level = ratio >= 1 ? "high" : ratio >= 0.8 ? "warn" : "ok";
	const levelPaint = paint.level(level);

	const cells = Math.max(BAR_MIN, Math.min(BAR_MAX, Math.floor(width / 5)));
	// The marker always shows, but keeps track cells after it so it never looks like an end cap.
	const marker = compactionAt && context.window > 0 ? (compactionAt / context.window) * 100 : undefined;
	const bar = slimBar(kit, percent, cells, level, marker, MARKER_END_GAP);
	const pct = context.percent === null ? "?" : `${Math.round(context.percent)}%`;
	const full = `${bar.plain} ${pct}`;
	const pctPaint = level === "ok" ? paint.muted : levelPaint;

	const used = context.tokens === null ? "?" : formatTokens(context.tokens);
	return [
		{ text: full, priority: 1, paint: (t) => (t === full ? `${bar.styled} ${pctPaint(pct)}` : pctPaint(t)) },
		seg(`${used}/${formatTokens(context.window)}`, 6, paint.dim),
	];
}

