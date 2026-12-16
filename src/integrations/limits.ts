// Claude subscription limits (Pro/Max): how much of the 5-hour and 7-day
// windows is used, from GET https://api.anthropic.com/api/oauth/usage, the
// endpoint Claude Code's /usage reads (undocumented; read defensively). It is
// asked for the current model's login, so the reading is always that
// account's. The anthropic-ratelimit-unified-* response headers are not used:
// pi does not say which provider a response came from, and other extensions
// (observational memory's Haiku calls) may use another login.
//
// Utilization comes as a percent (0..100).

import type { Kit } from "../ui/design.ts";

export type WindowKey = "5h" | "7d";

export interface LimitWindow {
	readonly key: WindowKey;
	/** Percent used, 0..100 (can briefly exceed 100). */
	readonly used: number;
	/** Date.now() when the window resets, if known. */
	readonly resetsAt?: number;
}

export interface Limits {
	/** Date.now() when this reading was taken. */
	readonly observedAt: number;
	readonly windows: readonly LimitWindow[];
}

export const USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
export const USAGE_HEADERS = { "anthropic-beta": "oauth-2025-04-20" } as const;
/** How often the usage endpoint is asked: it is shared with Claude Code, so gently. */
export const USAGE_POLL_MS = 5 * 60_000;
/** After an answer, ask again at most this often. */
export const USAGE_AFTER_ANSWER_MS = 60_000;

/** A tick may come a little early (timers of different windows drift). */
const TICK_SLACK_MS = 10_000;

/**
 * Whether to ask the usage endpoint now. `lastAskedAt` is shared by all pi
 * windows (see the usage cache): a tick asks when nobody asked in the last
 * ~5 minutes, an answer when nobody asked in the last minute.
 */
export function usageDue(lastAskedAt: number | undefined, now: number, reason: "tick" | "answer"): boolean {
	if (lastAskedAt === undefined) return true;
	const gap = reason === "tick" ? USAGE_POLL_MS - TICK_SLACK_MS : USAGE_AFTER_ANSWER_MS;
	return now - lastAskedAt >= gap;
}

/**
 * One login's entry in the usage cache file, shared by every pi window so
 * that they ask the endpoint once between them (it answers 429 when asked
 * too often) and a reloaded window shows the last reading at once.
 */
export interface UsageCacheEntry {
	readonly limits?: Limits;
	/** Date.now() when a window last asked the endpoint. */
	readonly askedAt?: number;
	/** No window asks before this time (after a 429 or an error). */
	readonly pausedUntil?: number;
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function asLimits(v: unknown): Limits | undefined {
	const l = v as { observedAt?: unknown; windows?: unknown } | undefined;
	if (!l || !isNum(l.observedAt) || !Array.isArray(l.windows)) return undefined;
	const windows = l.windows.filter(
		(w): w is LimitWindow => !!w && (w.key === "5h" || w.key === "7d") && isNum(w.used) && (w.resetsAt === undefined || isNum(w.resetsAt)),
	);
	return windows.length > 0 ? { observedAt: l.observedAt, windows } : undefined;
}

/** The entry for a login from the parsed cache file; anything malformed is left out. */
export function usageCacheEntry(file: unknown, provider: string): UsageCacheEntry {
	if (!file || typeof file !== "object") return {};
	const raw = (file as Record<string, unknown>)[provider] as Record<string, unknown> | undefined;
	if (!raw || typeof raw !== "object") return {};
	const limits = asLimits(raw.limits);
	return {
		...(isNum(raw.askedAt) ? { askedAt: raw.askedAt } : {}),
		...(limits ? { limits } : {}),
		...(isNum(raw.pausedUntil) ? { pausedUntil: raw.pausedUntil } : {}),
	};
}

/** The cache file with `patch` merged into one login's entry. */
export function withUsageCacheEntry(file: unknown, provider: string, patch: UsageCacheEntry): Record<string, UsageCacheEntry> {
	const all = file && typeof file === "object" ? { ...(file as Record<string, UsageCacheEntry>) } : {};
	all[provider] = { ...usageCacheEntry(file, provider), ...patch };
	return all;
}

const WARN = 80;
const HIGH = 95;

/** Limits from the usage endpoint's JSON, or undefined when it is not what we expect. */
export function fromAnthropicUsage(json: unknown, now: number): Limits | undefined {
	if (!json || typeof json !== "object") return undefined;
	const body = json as Record<string, unknown>;
	const windows: LimitWindow[] = [];
	for (const [key, field] of [
		["5h", "five_hour"],
		["7d", "seven_day"],
	] as const) {
		const bucket = body[field] as { utilization?: unknown; resets_at?: unknown } | null | undefined;
		if (!bucket || typeof bucket.utilization !== "number" || !Number.isFinite(bucket.utilization)) continue;
		const reset = typeof bucket.resets_at === "string" ? Date.parse(bucket.resets_at) : Number.NaN;
		windows.push({ key, used: bucket.utilization, ...(Number.isFinite(reset) ? { resetsAt: reset } : {}) });
	}
	return windows.length > 0 ? { observedAt: now, windows } : undefined;
}

/** The newest reading of each window. */
export function mergeLimits(current: Limits | undefined, next: Limits): Limits {
	if (!current) return next;
	const [older, newer] = current.observedAt <= next.observedAt ? [current, next] : [next, current];
	const byKey = new Map<WindowKey, LimitWindow>();
	for (const w of older.windows) byKey.set(w.key, w);
	for (const w of newer.windows) byKey.set(w.key, w);
	const order: WindowKey[] = ["5h", "7d"];
	return { observedAt: newer.observedAt, windows: order.flatMap((k) => (byKey.has(k) ? [byKey.get(k)!] : [])) };
}

/** "5h 34% · 7d 61%"; amber from 80 %, red from 95 %, with the time to reset once nearly full. */
export function limitsText(kit: Kit, limits: Limits, now: number): string {
	const { paint } = kit;
	return limits.windows
		.map((w) => {
			const expired = w.resetsAt !== undefined && w.resetsAt <= now;
			const used = expired ? 0 : Math.round(w.used);
			const tone = used >= HIGH ? paint.error : used >= WARN ? paint.warning : paint.muted;
			const reset = !expired && used >= WARN && w.resetsAt !== undefined ? ` ${paint.dim(`↻${untilReset(w.resetsAt - now)}`)}` : "";
			return `${paint.dim(w.key)} ${tone(`${used}%`)}${reset}`;
		})
		.join(paint.dim(" · "));
}

/** "0:48" under a day, "2d" beyond. */
function untilReset(ms: number): string {
	const minutes = Math.max(0, Math.ceil(ms / 60_000));
	if (minutes >= 24 * 60) return `${Math.floor(minutes / (24 * 60))}d`;
	return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}
