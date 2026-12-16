// Editor: pi's own editor inside a closed box.
//
//   ╭─ 󰚩 claude-opus-5-5 · 󰧑 high ───────────╮
//   │ your prompt here                         │
//   ╰─────────────────────────────── ↓ 2 more ─╯
//
// pi's editor is given 2 columns of padding on each side, which it already uses
// for layout, cursor placement and mouse hit-testing. Tau draws the rails over
// that padding, so nothing about editing or clicking shifts. Only the border
// hooks are overridden; keys, autocomplete and IME stay pi's.
//
// With nova, the frame is a cyan-to-violet gradient (bash colour in bash mode) and
// the thinking level keeps its own colour in the label. Other looks use pi's
// solid, thinking-coloured border.

import { CustomEditor, type KeybindingsManager } from "@earendil-works/pi-coding-agent";
import type { EditorTheme, TUI } from "@earendil-works/pi-tui";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { TauConfig } from "../core/config.ts";
import { barCells } from "../core/context.ts";
import { formatTokens } from "../core/format.ts";
import type { ContextSnapshot } from "./state.ts";
import type { Kit, ThinkingLevel } from "./design.ts";

/** Rail + one space on each side. */
const BOX_PADDING = 2;
const MIN_BOX_WIDTH = 8;
const MIN_SHRUNK = 6;

export interface EditorDeps {
	readonly config: () => TauConfig;
	readonly kit: () => Kit;
	readonly thinking: () => ThinkingLevel;
	readonly model: () => { readonly provider?: string; readonly id: string } | undefined;
	readonly context: () => ContextSnapshot | undefined;
	/** Token count at which context gets compacted, if known. */
	readonly compactionAt: () => number | undefined;
	readonly isWorking: () => boolean;
	/** Arms (until the given wall-clock time) or disarms the double-Esc stop. */
	readonly armEscape: (until: number) => void;
	readonly escapeArmedUntil: () => number;
}

/** How long after the first Esc a second one stops the run. */
export const ESC_WINDOW_MS = 1_500;

interface Piece {
	readonly text: string;
	readonly paint: (text: string) => string;
}

/** One label variant, from richest to plainest; the first that fits is used. */
type Label = readonly Piece[];

/** Paints a run of border characters starting at a column. */
type RulePaint = (text: string, startCol: number) => string;

export class TauEditor extends CustomEditor {
	private readonly deps: EditorDeps;
	/** The bottom border from the current render, used to find it in the output. */
	private bottomBorder: string | undefined;
	/** Rail painters for the current render. */
	private rails: { left: string; right: string } | undefined;

	private readonly keys: KeybindingsManager;

	constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager, deps: EditorDeps) {
		super(tui, theme, keybindings, { paddingX: BOX_PADDING, embedWorkingStatus: deps.config().editor.spinnerInBorder });
		this.deps = deps;
		this.keys = keybindings;
	}

	/**
	 * Double Esc to stop: while the agent works, the first Esc only arms (the
	 * footer says "esc again to stop"); a second one within ESC_WINDOW_MS goes
	 * through to pi and stops the run. Esc still closes autocomplete at once.
	 */
	override handleInput(data: string): void {
		if (
			this.deps.config().editor.doubleEscape &&
			this.deps.isWorking() &&
			!this.isShowingAutocomplete() &&
			this.keys.matches(data, "app.interrupt")
		) {
			const now = Date.now();
			if (now > this.deps.escapeArmedUntil()) {
				this.deps.armEscape(now + ESC_WINDOW_MS);
				this.tui.requestRender();
				return;
			}
			this.deps.armEscape(0);
		}
		super.handleInput(data);
	}

	/** The rails live in the padding, so the padding is fixed. */
	override setPaddingX(_padding: number): void {
		super.setPaddingX(BOX_PADDING);
	}

	override render(width: number): string[] {
		if (width < MIN_BOX_WIDTH) return super.render(width);
		this.bottomBorder = undefined;
		const rule = this.rulePainter(width);
		const box = this.deps.kit().lines.box;
		this.rails = { left: rule(box.v, 0), right: rule(box.v, width - 1) };

		const lines = [...super.render(width)];
		const bottom = this.bottomBorder === undefined ? -1 : lines.indexOf(this.bottomBorder, 1);
		if (bottom < 0) return lines;
		for (let i = 1; i < bottom; i++) {
			// Content lines start and end with plain padding spaces; swap the outer ones for rails.
			lines[i] = this.rails.left + lines[i]!.slice(1, -1) + this.rails.right;
		}
		return lines;
	}

	protected override renderTopBorder(width: number, hiddenLineCount: number): string {
		if (width < MIN_BOX_WIDTH) return super.renderTopBorder(width, hiddenLineCount);
		const { box, h } = this.deps.kit().lines;
		const rule = this.rulePainter(width);
		// While working with an embedded spinner, pi draws its status into the border.
		if (this.embedWorkingStatus && this.deps.isWorking()) {
			const inner = super.renderTopBorder(width - 2, hiddenLineCount).replaceAll("─", h);
			return rule(box.tl, 0) + inner + rule(box.tr, width - 1);
		}
		const more = hiddenLineCount > 0 ? `↑ ${hiddenLineCount} more` : "";
		const label = this.deps.config().editor.modeLabel ? this.labels() : [];
		return this.frame(width, box.tl, box.tr, label, more, rule);
	}

	protected override renderBottomBorder(width: number, hiddenLineCount: number): string {
		if (width < MIN_BOX_WIDTH) return super.renderBottomBorder(width, hiddenLineCount);
		const { box } = this.deps.kit().lines;
		const rule = this.rulePainter(width);
		const bar = this.deps.config().editor.contextBar ? this.contextFrame(width, hiddenLineCount, rule) : undefined;
		const more = hiddenLineCount > 0 ? `↓ ${hiddenLineCount} more` : "";
		this.bottomBorder = bar ?? this.frame(width, box.bl, box.br, [], more, rule);
		return this.bottomBorder;
	}

	private isBash(): boolean {
		return this.getText().trimStart().startsWith("!");
	}

	/** Solid pi border colour, or with nova a cyan-to-violet gradient (bash colour in bash mode). */
	private rulePainter(width: number): RulePaint {
		const fx = this.deps.kit().fx;
		if (!fx) return (text) => this.borderColor(text);
		const from = this.isBash() ? fx.token("bashMode") : fx.palette.cyan;
		const ramp = fx.ramp(width, from, fx.palette.violet);
		return (text, startCol) => fx.paintRamp(text, ramp, startCol);
	}

	/**
	 * Label variants from richest to plainest:
	 *   provider / model · thinking → provider / model → model → shortened model.
	 */
	private labels(): Label[] {
		const kit = this.deps.kit();
		const { icons, paint, fx } = kit;
		const model = this.deps.model();
		const strong = (t: string) => bold(paint.accent(t));
		const sep: Piece = { text: " · ", paint: paint.dim };

		const level = this.deps.thinking();
		let mode: Piece | undefined;
		if (this.isBash()) {
			mode = { text: `${icons.bash}${kit.gap(icons.bash)}bash`, paint: (t) => bold(fx ? fx.fg(fx.token("bashMode"), t) : this.borderColor(t)) };
		} else if (level !== "off") {
			mode = { text: `${icons.thinking}${kit.gap(icons.thinking)}${level}`, paint: (t) => bold(fx ? paint.thinking(level)(t) : this.borderColor(t)) };
		}

		if (!model) return mode ? [[mode]] : [];
		const brand = kit.modelIcon(model.provider, model.id);
		const head: Piece = { text: `${brand}${kit.gap(brand)}`, paint: paint.accent };
		const provider: Piece[] = model.provider
			? [
					{ text: model.provider, paint: paint.muted },
					{ text: " / ", paint: paint.dim },
				]
			: [];
		const id: Piece = { text: model.id, paint: strong };
		const variants: Label[] = [];
		if (mode) variants.push([head, ...provider, id, sep, mode]);
		variants.push([head, ...provider, id]);
		if (provider.length > 0) variants.push([head, id]);
		return variants;
	}

	/** ╭─ label ─────────── more ─╮ */
	private frame(width: number, left: string, right: string, labels: readonly Label[], more: string, rule: RulePaint): string {
		const h = this.deps.kit().lines.h;
		const rightText = more ? ` ${more} ` : "";
		const trail = more ? 1 : 0;
		// Room for the label: corners, one lead rule, the right side and at least one fill rule.
		const room = width - 2 - 1 - trail - visibleWidth(rightText) - 1;
		const fitted = fitLabel(labels, room);
		const lead = fitted.width > 0 ? 1 : 0;
		const fill = width - 2 - lead - fitted.width - trail - visibleWidth(rightText);
		if (fill < 1) return rule(left + h.repeat(width - 2) + right, 0);
		const head = left + h.repeat(lead);
		const tailStart = visibleWidth(head) + fitted.width;
		return rule(head, 0) + fitted.text + rule(h.repeat(fill) + rightText + h.repeat(trail) + right, tailStart);
	}

	/**
	 * ╰─ ━━━━━━━━━━━━╸──────────┃──────── 420k / 1M · 42% ─╯
	 * The track is drawn in the border colour, so an empty bar reads as plain border.
	 */
	private contextFrame(width: number, hiddenLineCount: number, rule: RulePaint): string | undefined {
		const context = this.deps.context();
		if (!context || !(context.window > 0)) return undefined;
		const kit = this.deps.kit();
		const { box, h } = kit.lines;
		const { paint, fx } = kit;

		const threshold = this.deps.compactionAt();
		const percent = context.percent ?? 0;
		const ratio = context.tokens !== null && threshold ? context.tokens / threshold : percent / 100;
		const level = ratio >= 1 ? "high" : ratio >= 0.8 ? "warn" : "ok";
		const levelPaint = paint.level(level);

		const used = context.tokens === null ? "?" : formatTokens(context.tokens);
		const more = hiddenLineCount > 0 ? `↓ ${hiddenLineCount} more · ` : "";
		const numbers = `${used} / ${formatTokens(context.window)}`;
		const pct = context.percent === null ? "" : ` · ${Math.round(context.percent)}%`;
		const infoWidth = visibleWidth(more + numbers + pct);
		const info = paint.dim(more) + paint.muted(numbers) + (pct ? paint.dim(" · ") + levelPaint(pct.slice(3)) : "");

		// ╰─␠bar␠info␠─╯
		const cells = width - 7 - infoWidth;
		if (cells < MIN_BAR_CELLS) return undefined;
		const markerPercent = threshold ? (threshold / context.window) * 100 : undefined;
		const layout = barCells(percent, cells, markerPercent);

		const filledCount = layout.filter((c) => c === "full" || c === "half").length;
		const fillRamp = fx ? fx.ramp(Math.max(1, filledCount), fx.palette.mint, levelColor(kit, level)) : undefined;
		// A landmark, not a warning: amber is kept for "act now".
		const marker = fx ? (t: string) => fx.fg(fx.palette.glow, t) : paint.text;

		let bar = "";
		let filledIndex = 0;
		const barStart = 3;
		for (let i = 0; i < layout.length; i++) {
			const cell = layout[i];
			if (cell === "marker") bar += bold(marker("┃"));
			else if (cell === "empty") bar += rule(h, barStart + i);
			else {
				const glyph = cell === "full" ? "━" : "╸";
				bar += fx && fillRamp ? fx.paintRamp(glyph, fillRamp, filledIndex) : levelPaint(glyph);
				filledIndex++;
			}
		}
		return rule(`${box.bl}${h} `, 0) + bar + " " + info + rule(` ${h}${box.br}`, width - 3);
	}
}

const MIN_BAR_CELLS = 10;

function levelColor(kit: Kit, level: "ok" | "warn" | "high") {
	const p = kit.fx!.palette;
	return level === "ok" ? p.cyan : level === "warn" ? p.amber : p.pink;
}

/** Picks the first label variant that fits; shortens the last one if none does. */
export function fitLabel(variants: readonly Label[], room: number): { text: string; width: number } {
	const widthOf = (label: Label) => 2 + label.reduce((sum, p) => sum + visibleWidth(p.text), 0);
	const render = (label: Label) => ` ${label.map((p) => p.paint(p.text)).join("")} `;
	for (const label of variants) {
		if (label.length > 0 && widthOf(label) <= room) return { text: render(label), width: widthOf(label) };
	}
	const last = variants.at(-1);
	if (!last || last.length === 0) return { text: "", width: 0 };
	// Shorten the final piece of the plainest variant.
	const fixed = last.slice(0, -1);
	const tail = last.at(-1)!;
	const available = room - 2 - fixed.reduce((sum, p) => sum + visibleWidth(p.text), 0);
	if (available < MIN_SHRUNK) return { text: "", width: 0 };
	const shortened: Label = [...fixed, { ...tail, text: truncateToWidth(tail.text, available, "…") }];
	return { text: render(shortened), width: widthOf(shortened) };
}

function bold(text: string): string {
	return `\x1b[1m${text}\x1b[22m`;
}
