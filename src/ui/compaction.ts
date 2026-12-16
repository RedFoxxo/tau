// pi's compaction block, in Tau's style: a quiet divider where the context was
// compacted, instead of a filled panel. pi draws it itself
// (CompactionSummaryMessageComponent) and offers no renderer hook, so tau.ts
// swaps the drawing on that class; this file only builds the line.

import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { formatTokens } from "../core/format.ts";
import type { Kit } from "./design.ts";
import { clockTime } from "./turns.ts";

export interface CompactionInfo {
	readonly tokensBefore: number;
	/** When it happened, if known. */
	readonly at?: number;
}

/** " ◆  compacted · 728k tokens · 14:32 ──────── ctrl+o to read " */
export function compactionLine(kit: Kit, info: CompactionInfo, width: number, expanded: boolean, expandKey: string): string {
	const { paint } = kit;
	const icon = kit.icons.memory;
	const time = info.at !== undefined ? ` · ${clockTime(info.at)}` : "";
	const head = ` ${paint.secondary(icon)}${kit.gap(icon)}${paint.secondary("compacted")}${paint.dim(` · ${formatTokens(info.tokensBefore)} tokens${time}`)} `;
	const hint = expanded ? "" : ` ${paint.dim(expandKey)}${paint.dim(" to read")} `;
	const rule = (n: number) => paint.dim(kit.lines.h.repeat(Math.max(0, n)));
	const headWidth = visibleWidth(head);
	const MIN_RULE = 3;
	if (hint && headWidth + MIN_RULE + visibleWidth(hint) <= width) {
		return head + rule(width - headWidth - visibleWidth(hint)) + hint;
	}
	if (headWidth + MIN_RULE <= width) return head + rule(width - headWidth);
	const cut = truncateToWidth(head, width, "…");
	return cut + " ".repeat(Math.max(0, width - visibleWidth(cut)));
}
