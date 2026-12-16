// Startup header: the brand line, then one card per kind of loaded resource
// (context files, skills, prompts, extensions) with every name in a grid.
// Replaces pi's [Context] [Skills] … listing when quietStartup is "header".

import type { Theme } from "@earendil-works/pi-coding-agent";
import type { TauConfig } from "../core/config.ts";
import { gridRows, splitLayout, type Inventory } from "../core/inventory.ts";
import { layoutRow, type Measure } from "../core/layout.ts";
import { getKit, type Kit } from "./design.ts";
import { renderPanel } from "./panel.ts";
import type { LiveState } from "./state.ts";

const GRID_GAP = 2;
const COLUMN_GAP = 1;
/** Narrowest useful card; below twice this the cards stack. */
const MIN_CARD = 30;
const PANEL_CHROME = 6;
const MARGIN = 1;

export class TauHeader {
	private cacheKey = "";
	private cachedInventory: Inventory | undefined;
	private cached: string[] = [];
	private readonly theme: Theme;
	private readonly config: () => TauConfig;
	private readonly measure: Measure;
	private readonly piVersion: string;
	private readonly state: LiveState;

	constructor(theme: Theme, config: () => TauConfig, measure: Measure, piVersion: string, state: LiveState) {
		this.theme = theme;
		this.config = config;
		this.measure = measure;
		this.piVersion = piVersion;
		this.state = state;
	}

	render(width: number): string[] {
		const config = this.config();
		const key = `${width}|${config.preset}|${config.icons}|${this.state.quietStartup}`;
		if (key === this.cacheKey && this.cachedInventory === this.state.inventory) return this.cached;
		this.cacheKey = key;
		this.cachedInventory = this.state.inventory;

		const kit = getKit(this.theme, config.preset, config.icons);
		const lines = ["", ` ${this.brandRow(kit, Math.max(0, width - 2))}`, ""];
		const inventory = this.state.inventory;
		if (this.state.quietStartup && inventory) lines.push(...this.cards(kit, inventory, width), "");
		this.cached = lines;
		return lines;
	}

	invalidate(): void {
		this.cacheKey = "";
	}

	private brandRow(kit: Kit, width: number): string {
		const { paint } = kit;
		return layoutRow(
			[
				{ text: `${kit.icons.brand} tau`, priority: 0, paint: paint.brand },
				{ text: `pi ${this.piVersion}`, priority: 2, paint: paint.dim },
			],
			[{ text: "/tau settings   / commands   ! bash   @ files", priority: 1, paint: (t) => hints(t, paint.muted, paint.dim) }],
			{ width, separator: "  ", paintSeparator: (t) => t, measure: this.measure },
		);
	}

	/**
	 * Quiet cards (dim border, no fill, dim names in aligned columns), placed
	 * side by side in balanced columns so the block stays short.
	 *
	 *   ╭─ skills 19 ──────────────────────────╮ ╭─ extensions 10 ──────────────────╮
	 *   │  angular            leafwiki          │ │  multiauth            pi-web-access │
	 *   │  angular-developer  microsoft365      │ ╰──────────────────────────────────╯
	 *   ╰───────────────────────────────────────╯ ╭─ prompts 6 ──────────────────────╮
	 */
	private cards(kit: Kit, inventory: Inventory, width: number): string[] {
		const { icons, paint } = kit;
		const area = Math.max(0, width - MARGIN * 2);
		const sections: Array<[string, string, readonly string[]]> = [
			[icons.skills, "skills", inventory.skills],
			[icons.extensions, "extensions", inventory.extensions],
			[icons.prompts, "prompts", inventory.prompts],
			[icons.contextFiles, "context", inventory.context.map((p) => p.split("/").pop() ?? p)],
		];
		const present = sections.filter(([, , items]) => items.length > 0);
		if (present.length === 0 || area < MIN_CARD) return [];

		const rowsAt = (items: readonly string[], cardWidth: number) => gridRows(items, Math.max(1, cardWidth - PANEL_CHROME), GRID_GAP);
		const card = ([icon, name, items]: [string, string, readonly string[]], cardWidth: number) => {
			const title = `${paint.dim(icon)}${kit.gap(icon)}${paint.muted(name)} ${paint.dim(String(items.length))}`;
			const { rows, widths } = rowsAt(items, cardWidth);
			const content = rows.map((row) =>
				row.map((item, c) => paint.dim(item) + (c < row.length - 1 ? " ".repeat(widths[c]! - [...item].length + GRID_GAP) : "")).join(""),
			);
			return renderPanel(content, cardWidth, title, kit, this.theme, { padY: 0, tone: "quiet" });
		};

		const margin = " ".repeat(MARGIN);
		const layout = splitLayout(present.length, area, COLUMN_GAP, MIN_CARD, (i, w) => rowsAt(present[i]![2], w).rows.length + 2);
		if (!layout) return present.flatMap((section) => card(section, area)).map((line) => margin + line);

		// Main card on the left, the others stacked on the right.
		const left = card(present[0]!, layout.mainWidth);
		const right = present.slice(1).flatMap((section) => card(section, layout.sideWidth));
		const height = Math.max(left.length, right.length);
		const blankLeft = " ".repeat(layout.mainWidth);
		return Array.from({ length: height }, (_, row) => margin + (left[row] ?? blankLeft) + " ".repeat(COLUMN_GAP) + (right[row] ?? ""));
	}
}

/** Paints the leading token of each hint (/tau, /, !, @) brighter than its label. */
function hints(text: string, strong: (t: string) => string, weak: (t: string) => string): string {
	return text
		.split("   ")
		.map((part) => {
			const space = part.indexOf(" ");
			return space < 0 ? weak(part) : strong(part.slice(0, space)) + weak(part.slice(space));
		})
		.join("   ");
}

/** Empty header for `header: "none"`. */
export class EmptyHeader {
	render(): string[] {
		return [];
	}
	invalidate(): void {}
}
