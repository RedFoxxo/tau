// Priority-based single-row layout. Segments are measured as plain text and
// styled only after the layout is decided, so width math never sees ANSI codes.

export interface Segment {
	/** Plain text, used for measuring. */
	readonly text: string;
	/** Lower numbers survive longer when the row is too narrow. */
	readonly priority: number;
	/** Turns the plain text into styled output. */
	readonly paint: (text: string) => string;
}

export interface Measure {
	width(plain: string): number;
	/** Truncates plain text to a column width, adding an ellipsis when cut. */
	truncate(plain: string, width: number): string;
}

export interface RowOptions {
	readonly width: number;
	readonly separator: string;
	readonly paintSeparator: (text: string) => string;
	readonly measure: Measure;
	/** Minimum gap between the left and right groups. */
	readonly gap?: number;
}

/** Lays out left- and right-aligned segment groups into exactly `width` columns. */
export function layoutRow(left: readonly Segment[], right: readonly Segment[], options: RowOptions): string {
	const { width, separator, measure } = options;
	if (width <= 0) return "";
	const gap = options.gap ?? 2;
	const sepWidth = measure.width(separator);

	const l = left.filter((s) => s.text.length > 0).map((s) => ({ seg: s, w: measure.width(s.text), text: s.text }));
	const r = right.filter((s) => s.text.length > 0).map((s) => ({ seg: s, w: measure.width(s.text), text: s.text }));

	const groupWidth = (g: typeof l) => g.reduce((sum, item) => sum + item.w, 0) + Math.max(0, g.length - 1) * sepWidth;
	const total = () => groupWidth(l) + groupWidth(r) + (l.length > 0 && r.length > 0 ? gap : 0);

	// Drop the least important segment until the row fits or one segment is left.
	while (total() > width && l.length + r.length > 1) {
		let worstGroup = l;
		let worstIndex = -1;
		let worstPriority = Number.NEGATIVE_INFINITY;
		for (const group of [l, r]) {
			for (let i = 0; i < group.length; i++) {
				const p = group[i]!.seg.priority;
				if (p >= worstPriority) {
					worstPriority = p;
					worstGroup = group;
					worstIndex = i;
				}
			}
		}
		worstGroup.splice(worstIndex, 1);
	}

	// A single segment that is still too wide gets truncated.
	const only = l[0] ?? r[0];
	if (total() > width && only) {
		only.text = measure.truncate(only.text, width);
		only.w = measure.width(only.text);
	}

	const render = (g: typeof l) => g.map((item) => item.seg.paint(item.text)).join(options.paintSeparator(separator));
	const padding = Math.max(0, width - total()) + (l.length > 0 && r.length > 0 ? gap : 0);
	return `${render(l)}${" ".repeat(padding)}${render(r)}`;
}

/**
 * Lays out one row, or two when the essential segments (priority <= `essential`)
 * of both sides cannot share a line. Non-essential segments are dropped first,
 * least important first; essential ones are never dropped, only split onto a
 * second row (place first, facts right-aligned below).
 */
export function layoutResponsive(
	left: readonly Segment[],
	right: readonly Segment[],
	options: RowOptions,
	essential: number,
	/** Before dropping anything, put the right side on a row of its own (right-aligned). */
	splitFirst = false,
): string[] {
	const { measure, width } = options;
	const gap = options.gap ?? 2;
	const sepWidth = measure.width(options.separator);
	const widthOf = (segs: readonly Segment[]) =>
		segs.reduce((sum, s) => sum + measure.width(s.text), 0) + Math.max(0, segs.length - 1) * sepWidth;
	const total = (l: readonly Segment[], r: readonly Segment[]) =>
		widthOf(l) + widthOf(r) + (l.length > 0 && r.length > 0 ? gap : 0);

	let l = left.filter((s) => s.text.length > 0);
	let r = right.filter((s) => s.text.length > 0);
	if (splitFirst && l.length > 0 && r.length > 0 && total(l, r) > width) {
		return [...layoutResponsive(l, [], options, essential), ...layoutResponsive([], r, options, essential)];
	}
	// Drop optional segments, least important first, until the row fits.
	while (total(l, r) > width) {
		const optional = [...l, ...r].filter((s) => s.priority > essential);
		if (optional.length === 0) break;
		const worst = optional.reduce((a, b) => (b.priority >= a.priority ? b : a));
		l = l.filter((s) => s !== worst);
		r = r.filter((s) => s !== worst);
	}
	if (total(l, r) <= width) return [layoutRow(l, r, options)];
	// Essentials don't fit side by side: give each side its own row.
	return [layoutRow(left, [], options), layoutRow(right, [], options)];
}
