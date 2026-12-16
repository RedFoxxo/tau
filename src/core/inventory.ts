// What pi loaded: context files, skills, prompts and extensions, plus a
// column-major grid layout for showing them. Pure; the caller supplies pi's data.

export interface Inventory {
	readonly context: readonly string[];
	readonly skills: readonly string[];
	readonly prompts: readonly string[];
	readonly extensions: readonly string[];
}

export interface CommandLike {
	readonly name: string;
	readonly source: string;
	readonly sourceInfo?: { readonly source?: string; readonly path?: string };
}

export interface ToolLike {
	readonly sourceInfo?: { readonly source?: string; readonly path?: string };
}

export function buildInventory(input: {
	commands: readonly CommandLike[];
	tools: readonly ToolLike[];
	settings: unknown;
	contextFiles: readonly string[];
}): Inventory {
	const skills = new Set<string>();
	const prompts = new Set<string>();
	const extensions = new Set<string>();

	for (const c of input.commands) {
		if (c.source === "skill") skills.add(c.name.replace(/^skill:/, ""));
		else if (c.source === "prompt") prompts.add(`/${c.name}`);
		else if (c.source === "extension") addExtension(extensions, c.sourceInfo);
	}
	for (const t of input.tools) addExtension(extensions, t.sourceInfo);

	// Extensions that only listen to events register nothing; take them from settings too.
	const settings = record(input.settings);
	for (const entry of list(settings.packages)) {
		if (typeof entry === "string") addName(extensions, packageName(entry));
		else {
			const pkg = record(entry);
			const only = pkg.extensions;
			if (Array.isArray(only) && only.length === 0) continue; // package loads no extensions
			if (typeof pkg.source === "string") addName(extensions, packageName(pkg.source));
		}
	}
	for (const path of list(settings.extensions)) {
		if (typeof path === "string") addName(extensions, pathName(path));
	}

	return {
		context: [...input.contextFiles],
		skills: sorted(skills),
		prompts: sorted(prompts),
		extensions: sorted(extensions),
	};
}

/** npm:@scope/name@1.2.3 → name · git:github.com/user/repo@v1 → repo · ./path → basename. */
export function packageName(source: string): string {
	let s = source.replace(/^(npm|git|https?):/, "");
	s = s.replace(/\/+$/, "");
	const at = s.lastIndexOf("@");
	if (at > 0) s = s.slice(0, at);
	return s.split("/").pop() ?? s;
}

/** …/plugins/<name>/pi/extensions → name · …/name.ts → name · …/name/index.ts → name. */
export function pathName(path: string): string {
	const plugin = /\/plugins\/([^/]+)\//.exec(path);
	if (plugin?.[1]) return plugin[1];
	const parts = path.replace(/\/+$/, "").split("/");
	let last = parts.pop() ?? path;
	if (/^index\.[cm]?[jt]s$/.test(last)) last = parts.pop() ?? last;
	if (last === "src" || last === "dist") last = parts.pop() ?? last;
	if (last === "extensions") last = parts.pop() ?? last;
	return last.replace(/\.[cm]?[jt]s$/, "");
}

function addExtension(into: Set<string>, info: CommandLike["sourceInfo"]): void {
	const source = info?.source;
	if (!source || source === "builtin") return;
	// "local" (settings path) and "cli" (pi -e) point at files; packages carry a source id.
	addName(into, source === "local" || source === "cli" ? pathName(info?.path ?? "") : packageName(source));
}

function addName(into: Set<string>, name: string): void {
	if (name && name !== "builtin") into.add(name);
}

/**
 * Column-major grid like `ls -C`: each column is as wide as its own longest
 * item, using as many columns as fit in `width`.
 */
export function gridRows(items: readonly string[], width: number, gap = 2): { rows: string[][]; widths: number[] } {
	if (items.length === 0 || width <= 0) return { rows: [], widths: [] };
	const len = items.map((i) => [...i].length);
	for (let cols = Math.min(items.length, Math.max(1, Math.floor(width / 2))); cols >= 1; cols--) {
		const rowCount = Math.ceil(items.length / cols);
		const widths: number[] = [];
		for (let c = 0; c * rowCount < items.length; c++) {
			widths.push(Math.max(...len.slice(c * rowCount, (c + 1) * rowCount)));
		}
		const total = widths.reduce((a, b) => a + b, 0) + gap * (widths.length - 1);
		if (total <= width || cols === 1) {
			const rows: string[][] = Array.from({ length: rowCount }, () => []);
			items.forEach((item, i) => rows[i % rowCount]!.push(item));
			return { rows, widths };
		}
	}
	return { rows: [], widths: [] };
}

/**
 * Splits `area` columns into a main card on the left and a stack of side cards
 * on the right, choosing the split that minimises the taller side.
 * `heightAt(card, width)` returns a card's height when drawn `width` wide.
 */
export function splitLayout(
	cards: number,
	area: number,
	gap: number,
	minWidth: number,
	heightAt: (card: number, width: number) => number,
): { mainWidth: number; sideWidth: number; height: number } | undefined {
	if (cards < 2 || area < minWidth * 2 + gap) return undefined;
	let best: { mainWidth: number; sideWidth: number; height: number } | undefined;
	for (let mainWidth = minWidth; mainWidth <= area - gap - minWidth; mainWidth++) {
		const sideWidth = area - gap - mainWidth;
		const main = heightAt(0, mainWidth);
		let side = 0;
		for (let i = 1; i < cards; i++) side += heightAt(i, sideWidth);
		const height = Math.max(main, side);
		// Prefer the lowest; on ties prefer a wider main card (fewer, longer rows read better).
		if (!best || height < best.height || (height === best.height && mainWidth > best.mainWidth)) {
			best = { mainWidth, sideWidth, height };
		}
	}
	return best;
}

/** Flows items into rows no wider than `width`, joined by `separator`. A too-long item gets its own row. */
export function flowRows(items: readonly string[], width: number, separator = " · "): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let used = 0;
	for (const item of items) {
		const w = [...item].length;
		const add = row.length === 0 ? w : separator.length + w;
		if (row.length > 0 && used + add > width) {
			rows.push(row);
			row = [];
			used = 0;
		}
		used += row.length === 0 ? w : separator.length + w;
		row.push(item);
	}
	if (row.length > 0) rows.push(row);
	return rows;
}

function sorted(set: Set<string>): string[] {
	return [...set].sort((a, b) => a.localeCompare(b));
}

function list(value: unknown): unknown[] {
	return Array.isArray(value) ? value : [];
}

function record(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
