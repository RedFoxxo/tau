import assert from "node:assert/strict";
import { test } from "node:test";
import { cacheState, LONG_TTL_MS, nextCacheClock, SHORT_TTL_MS } from "../src/core/cache.ts";

test("a reply that touches the cache starts a 5-minute clock", () => {
	const clock = nextCacheClock(undefined, { cacheRead: 0, cacheWrite: 900 }, 1_000, false);
	assert.deepEqual(clock, { activeAt: 1_000, ttlMs: SHORT_TTL_MS });
	assert.deepEqual(cacheState(clock, 1_000 + 60_000), { kind: "warm", remainingMs: SHORT_TTL_MS - 60_000 });
	assert.deepEqual(cacheState(clock, 1_000 + SHORT_TTL_MS), { kind: "expired" });
});

test("1-hour writes or long retention give a 1-hour clock", () => {
	assert.equal(nextCacheClock(undefined, { cacheRead: 0, cacheWrite: 900, cacheWrite1h: 900 }, 0, false)?.ttlMs, LONG_TTL_MS);
	assert.equal(nextCacheClock(undefined, { cacheRead: 500, cacheWrite: 0 }, 0, true)?.ttlMs, LONG_TTL_MS);
});

test("a pure cache read keeps the previous retention", () => {
	const long = nextCacheClock(undefined, { cacheRead: 0, cacheWrite: 10, cacheWrite1h: 10 }, 0, false);
	assert.equal(nextCacheClock(long, { cacheRead: 500, cacheWrite: 0 }, 5, false)?.ttlMs, LONG_TTL_MS);
});

test("replies without cache activity leave the clock alone", () => {
	const clock = nextCacheClock(undefined, { cacheRead: 10, cacheWrite: 0 }, 0, false);
	assert.equal(nextCacheClock(clock, { cacheRead: 0, cacheWrite: 0 }, 99, false), clock);
	assert.equal(nextCacheClock(clock, undefined, 99, false), clock);
	assert.equal(cacheState(undefined, 0), undefined);
});
