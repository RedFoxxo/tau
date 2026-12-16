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
