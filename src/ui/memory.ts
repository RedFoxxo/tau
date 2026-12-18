// Observational memory results in the chat: one quiet line per saved step,
// with what was saved listed when the entry is expanded (pi's expand key).
//
//    memory · 3 observations saved
//      ▪ User prefers Hyprland's Lua config            ← important (amber)
//      · MailCraft runs in the cachyos distrobox

import type { Component } from "@earendil-works/pi-tui";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { MemoryEvent } from "../integrations/memory.ts";
import { oneLine, stripControl } from "../core/text.ts";
import type { Kit } from "./design.ts";

const INDENT = " ";
const ITEM_INDENT = "     ";

export function memoryLines(kit: Kit, event: MemoryEvent, expanded: boolean, width: number): string[] {
	const { paint, icons, gap } = kit;
	const head = `${INDENT}${paint.secondary(icons.memory)}${gap(icons.memory)}${paint.dim("memory")}${paint.dim(" · ")}${paint.muted(oneLine(event.headline))}`;
	const lines = [visibleWidth(head) > width ? truncateToWidth(head, width, "…") : head];
	if (!expanded) return lines;
	const textWidth = Math.max(10, width - ITEM_INDENT.length - 2);
	for (const item of event.items) {
		const bullet = item.important ? paint.warning("▪") : paint.dim("·");
		const wrapped = wrapTextWithAnsi(stripControl(item.text), textWidth);
		wrapped.forEach((part, i) => lines.push(`${ITEM_INDENT}${i === 0 ? bullet : " "} ${paint.muted(part)}`));
	}
	return lines;
}

/** The component pi draws for a memory entry; the kit is looked up on render so theme changes apply. */
export class MemoryEntry implements Component {
	private readonly kit: () => Kit;
	private readonly event: MemoryEvent;
	private readonly expanded: boolean;

	constructor(kit: () => Kit, event: MemoryEvent, expanded: boolean) {
		this.kit = kit;
		this.event = event;
		this.expanded = expanded;
	}

	render(width: number): string[] {
		return memoryLines(this.kit(), this.event, this.expanded, width);
	}

	invalidate(): void {}
}
