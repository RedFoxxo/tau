// Render benchmark: µs per footer render, cached vs rebuilt, against a naive
// baseline that re-sums the session on every frame (pi's example footer pattern).
// Run: npm run bench

import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { footerFor, liveState } from "../test/fixtures.ts";

const WIDTH = 140;
const ITERATIONS = 50_000;

function bench(name: string, fn: () => unknown): number {
	for (let i = 0; i < 2_000; i++) fn(); // warm up
	const start = performance.now();
	for (let i = 0; i < ITERATIONS; i++) fn();
	const us = ((performance.now() - start) / ITERATIONS) * 1_000;
	console.log(`${name.padEnd(42)} ${us.toFixed(2).padStart(8)} µs/render`);
	return us;
}

// Tau footer, nothing changed between frames (the common case).
const cachedState = liveState();
const cachedFooter = footerFor(cachedState);
const cached = bench("tau footer, unchanged frame (cached)", () => cachedFooter.render(WIDTH));

// Tau footer, state changes every frame (worst case: full rebuild each time).
const hotState = liveState();
const hotFooter = footerFor(hotState);
const rebuilt = bench("tau footer, changed every frame (rebuild)", () => {
	hotState.version++;
	return hotFooter.render(WIDTH);
});

// Naive baseline: sum 500 session messages, then style and pad, on every frame.
const entries = Array.from({ length: 500 }, () => ({
	type: "message",
	message: { role: "assistant", usage: { input: 1_000, output: 300, cost: { total: 0.004 } } },
}));
const naive = bench("naive footer, 500-message session", () => {
	let input = 0;
	let output = 0;
	let cost = 0;
	for (const e of entries) {
		if (e.type === "message" && e.message.role === "assistant") {
			input += e.message.usage.input;
			output += e.message.usage.output;
			cost += e.message.usage.cost.total;
		}
	}
	const left = `\x1b[2m↑${input} ↓${output} $${cost.toFixed(3)}\x1b[22m`;
	const right = "\x1b[2mclaude-opus-5-5 (main)\x1b[22m";
	const pad = " ".repeat(Math.max(1, WIDTH - visibleWidth(left) - visibleWidth(right)));
	return [truncateToWidth(left + pad + right, WIDTH)];
});

console.log("");
console.log(`cached frame is ${(naive / cached).toFixed(0)}× cheaper than the naive footer`);
console.log(`a full rebuild costs ${rebuilt.toFixed(1)} µs (${((rebuilt / 16_667) * 100).toFixed(2)}% of a 60 fps frame)`);
