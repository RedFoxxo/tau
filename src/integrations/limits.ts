// Claude subscription limits (Pro/Max): how much of the 5-hour and 7-day
// windows is used. Two sources, both undocumented by Anthropic and read
// defensively (anything unexpected means "no reading"):
//
//  - the anthropic-ratelimit-unified-* headers on every answer (free), and
//  - GET https://api.anthropic.com/api/oauth/usage, the endpoint Claude Code's
//    /usage reads, polled every few minutes so limits show before the first
//    answer.
//
// Utilization comes as a fraction (0..1) in headers and a percent (0..100)
// from the endpoint; both become a percent here.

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

const WARN = 80;
const HIGH = 95;

/** Limits from one answer's response headers, or undefined when it carries none (API keys). */
export function fromAnthropicHeaders(headers: Readonly<Record<string, string>>, now: number): Limits | undefined {
	const windows: LimitWindow[] = [];
	for (const key of ["5h", "7d"] as const) {
		const raw = Number.parseFloat(headers[`anthropic-ratelimit-unified-${key}-utilization`] ?? "");
		if (!Number.isFinite(raw)) continue;
		const reset = Number.parseFloat(headers[`anthropic-ratelimit-unified-${key}-reset`] ?? "");
		windows.push({
			key,
			used: raw <= 1 ? raw * 100 : raw,
			...(Number.isFinite(reset) ? { resetsAt: reset < 1e12 ? reset * 1000 : reset } : {}),
		});
	}
	return windows.length > 0 ? { observedAt: now, windows } : undefined;
}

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
