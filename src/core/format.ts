// Pure formatting helpers. No pi imports, so they are cheap to test and benchmark.

export function formatTokens(n: number): string {
	if (!Number.isFinite(n) || n < 0) return "0";
	if (n < 1_000) return `${Math.round(n)}`;
	if (n < 10_000) return `${trimZero((n / 1_000).toFixed(1))}k`;
	if (n < 1_000_000) return `${Math.round(n / 1_000)}k`;
	if (n < 10_000_000) return `${trimZero((n / 1_000_000).toFixed(1))}M`;
	return `${Math.round(n / 1_000_000)}M`;
}

export function formatCost(usd: number): string {
	if (!Number.isFinite(usd) || usd <= 0) return "$0";
	if (usd < 0.01) return `$${usd.toFixed(3)}`;
	if (usd < 100) return `$${usd.toFixed(2)}`;
	return `$${Math.round(usd)}`;
}

/** Compact duration for summaries: 420ms, 4.2s, 3m05s, 1h02m. */
export function formatDuration(ms: number): string {
	if (!Number.isFinite(ms) || ms < 0) return "0ms";
	if (ms < 1_000) return `${Math.round(ms)}ms`;
	if (ms < 60_000) return `${trimZero((ms / 1_000).toFixed(1))}s`;
	const totalSeconds = Math.floor(ms / 1_000);
	if (totalSeconds < 3_600) {
		return `${Math.floor(totalSeconds / 60)}m${pad2(totalSeconds % 60)}s`;
	}
	return `${Math.floor(totalSeconds / 3_600)}h${pad2(Math.floor((totalSeconds % 3_600) / 60))}m`;
}

/** Running clock for a live timer: 0:42, 3:05, 1:02:03. */
export function formatClock(ms: number): string {
	const totalSeconds = Math.max(0, Math.floor(ms / 1_000));
	const h = Math.floor(totalSeconds / 3_600);
	const m = Math.floor((totalSeconds % 3_600) / 60);
	const s = totalSeconds % 60;
	return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

/** Replace the home prefix with ~ and keep the tail when the path is too long. */
export function shortenPath(path: string, home: string | undefined, maxChars = 40): string {
	let result = path;
	if (home && (path === home || path.startsWith(`${home}/`))) {
		result = `~${path.slice(home.length)}`;
	}
	if (result.length <= maxChars) return result;
	const parts = result.split("/");
	let tail = parts[parts.length - 1] ?? result;
	for (let i = parts.length - 2; i >= 0; i--) {
		const next = `${parts[i]}/${tail}`;
		if (next.length + 2 > maxChars) break;
		tail = next;
	}
	return `…/${tail}`;
}

export type Level = "ok" | "warn" | "high";

export function contextLevel(percent: number): Level {
	if (percent >= 90) return "high";
	if (percent >= 70) return "warn";
	return "ok";
}

/** A fixed-width meter such as ━━━━──────. Returns plain text split into filled and empty parts. */
export function meter(percent: number, cells: number, full: string, empty: string): { filled: string; rest: string } {
	const clamped = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
	let filledCells = Math.round((clamped / 100) * cells);
	if (clamped > 0 && filledCells === 0) filledCells = 1;
	return { filled: full.repeat(filledCells), rest: empty.repeat(cells - filledCells) };
}

/** Half-cell meter: how many full cells and whether a half cell follows. */
export function smoothMeter(percent: number, cells: number): { full: number; half: boolean } {
	const clamped = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
	let halves = Math.round((clamped / 100) * cells * 2);
	if (clamped > 0 && halves === 0) halves = 1;
	return { full: Math.floor(halves / 2), half: halves % 2 === 1 };
}

function pad2(n: number): string {
	return n < 10 ? `0${n}` : `${n}`;
}

function trimZero(s: string): string {
	return s.endsWith(".0") ? s.slice(0, -2) : s;
}
