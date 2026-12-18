// Claude subscription limits (Pro/Max): how much of the 5-hour and 7-day
// windows is used. Two sources: the anthropic-ratelimit-unified-* headers of
// every Claude answer (free and live; sorted by organisation through
// LimitsRouter, since other extensions, such as observational memory's Haiku
// calls, may use another login), and GET https://api.anthropic.com/api/oauth/usage,
// the endpoint Claude Code's /usage reads (undocumented; read defensively),
// asked for the current model's login when no window has a fresh reading.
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
	/** Date.now() of this window's own reading, when it is older than the `Limits` it sits in. */
	readonly observedAt?: number;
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

/** A tick may come a little early (timers of different windows drift). */
const TICK_SLACK_MS = 10_000;

/**
 * Whether to ask the usage endpoint now. `lastAskedAt` is shared by all pi
 * windows (see the usage cache): ask when nobody asked in the last ~5 minutes.
 */
export function usageDue(lastAskedAt: number | undefined, now: number): boolean {
	if (lastAskedAt === undefined) return true;
	return now - lastAskedAt >= USAGE_POLL_MS - TICK_SLACK_MS;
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
	/** The login's organisation id, learned from answer headers (see LimitsRouter). */
	readonly org?: string;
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
		...(typeof raw.org === "string" && raw.org ? { org: raw.org } : {}),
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

/** The newest reading of each window (a window keeps its own time when the other reading is newer overall). */
export function mergeLimits(current: Limits | undefined, next: Limits): Limits {
	if (!current) return next;
	const observedAt = Math.max(current.observedAt, next.observedAt);
	const byKey = new Map<WindowKey, LimitWindow>();
	const at = (limits: Limits, w: LimitWindow) => w.observedAt ?? limits.observedAt;
	for (const limits of [current, next]) {
		for (const w of limits.windows) {
			const known = byKey.get(w.key);
			if (!known || at(limits, w) >= (known.observedAt ?? current.observedAt)) {
				const own = at(limits, w);
				const { observedAt: _drop, ...rest } = w;
				byKey.set(w.key, own < observedAt ? { ...rest, observedAt: own } : rest);
			}
		}
	}
	const order: WindowKey[] = ["5h", "7d"];
	return { observedAt, windows: order.flatMap((k) => (byKey.has(k) ? [byKey.get(k)!] : [])) };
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

/** Limits from one answer's response headers (fractions), or undefined when it carries none (API keys). */
export function fromAnthropicHeaders(headers: Readonly<Record<string, string>>, now: number): Limits | undefined {
	const windows: LimitWindow[] = [];
	for (const key of ["5h", "7d"] as const) {
		const raw = Number.parseFloat(headers[`anthropic-ratelimit-unified-${key}-utilization`] ?? "");
		if (!Number.isFinite(raw)) continue;
		const reset = Number.parseFloat(headers[`anthropic-ratelimit-unified-${key}-reset`] ?? "");
		windows.push({
			key,
			used: Math.round(raw * 10_000) / 100,
			...(Number.isFinite(reset) ? { resetsAt: reset < 1e12 ? reset * 1000 : reset } : {}),
		});
	}
	return windows.length > 0 ? { observedAt: now, windows } : undefined;
}

export const ORG_HEADER = "anthropic-organization-id";
/** A request without an answer after this long no longer counts as open. */
const OPEN_REQUEST_MS = 120_000;

/**
 * Sorts the limits in answer headers by account. pi does not say which login
 * a response came from, and two logins (say team and personal) can answer in
 * one session, so readings are kept per organisation (a response header).
 * Which organisation a login belongs to is learned when a lone request is
 * open: its response headers come first, then a stream event that names the
 * provider and model.
 */
export class LimitsRouter {
	private open: { model: string | undefined; at: number }[] = [];
	private pending: { org: string; model: string | undefined } | undefined;
	private readonly orgs = new Map<string, string>();
	private readonly readings = new Map<string, Limits>();

	/** True between a response's headers and the stream event that names its provider. */
	get awaitingStream(): boolean {
		return this.pending !== undefined;
	}

	request(model: string | undefined, now: number): void {
		this.open = this.open.filter((r) => now - r.at < OPEN_REQUEST_MS);
		this.open.push({ model, at: now });
	}

	/** Stores the reading under its organisation; returns it, if any. */
	response(headers: Readonly<Record<string, string>>, now: number): { org: string; limits: Limits } | undefined {
		const lone = this.open.length === 1 ? this.open[0] : undefined;
		this.open.shift();
		const org = headers[ORG_HEADER];
		const limits = fromAnthropicHeaders(headers, now);
		this.pending = org && lone ? { org, model: lone.model } : undefined;
		if (!org || !limits) return undefined;
		const merged = mergeLimits(this.readings.get(org), limits);
		this.readings.set(org, merged);
		return { org, limits: merged };
	}

	/** True when this event taught which organisation the provider belongs to. */
	stream(provider: string, model: string): boolean {
		const pending = this.pending;
		if (!pending || (pending.model !== undefined && pending.model !== model)) return false;
		this.pending = undefined;
		this.orgs.set(provider, pending.org);
		return true;
	}

	orgFor(provider: string): string | undefined {
		return this.orgs.get(provider);
	}

	setOrg(provider: string, org: string): void {
		this.orgs.set(provider, org);
	}

	limitsFor(provider: string): Limits | undefined {
		const org = this.orgs.get(provider);
		return org ? this.readings.get(org) : undefined;
	}
}
