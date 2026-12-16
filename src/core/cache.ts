// Prompt-cache expiry. A provider keeps a cached prompt warm for a fixed time
// after the last request that read or wrote it (Anthropic: 5 minutes, or
// 1 hour with extended retention). The next request after that pays full price.

export const SHORT_TTL_MS = 5 * 60_000;
export const LONG_TTL_MS = 60 * 60_000;
/** Below this the countdown turns to a warning colour. */
export const CACHE_WARN_MS = 60_000;

export interface CacheUsage {
	readonly cacheRead: number;
	readonly cacheWrite: number;
	/** Part of cacheWrite written with 1-hour retention (Anthropic only). */
	readonly cacheWrite1h?: number;
}

export interface CacheClock {
	/** Wall-clock ms of the last request that touched the cache. */
	readonly activeAt: number;
	readonly ttlMs: number;
}

/**
 * Updates the cache clock after a reply. Returns the previous clock when the
 * reply did not touch the cache. `longRetention` reflects PI_CACHE_RETENTION=long.
 */
export function nextCacheClock(
	previous: CacheClock | undefined,
	usage: CacheUsage | undefined,
	at: number,
	longRetention: boolean,
): CacheClock | undefined {
	if (!usage || (usage.cacheRead <= 0 && usage.cacheWrite <= 0)) return previous;
	const long = longRetention || (usage.cacheWrite1h ?? 0) > 0 || (usage.cacheWrite <= 0 && previous?.ttlMs === LONG_TTL_MS);
	return { activeAt: at, ttlMs: long ? LONG_TTL_MS : SHORT_TTL_MS };
}

export type CacheState = { kind: "warm"; remainingMs: number } | { kind: "expired" };

export function cacheState(clock: CacheClock | undefined, now: number): CacheState | undefined {
	if (!clock) return undefined;
	const remainingMs = clock.activeAt + clock.ttlMs - now;
	return remainingMs > 0 ? { kind: "warm", remainingMs } : { kind: "expired" };
}
