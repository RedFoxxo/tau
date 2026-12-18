// pi-subagents' notices in the chat (a child needs attention, a run finished,
// a supervisor ask, a watchdog warning) drawn as Tau rows instead of padded
// bands:
//
//    🤖  worker needs attention                                     ctrl+o
//   │   The worker asks which branch to use.          (open, like tool output)
//
// pi gives a message type to the first extension that registers a renderer
// for it, and pi-subagents loads first; pi has no way to wrap another
// extension's message renderer. So Tau wraps pi's renderer lookup (the public
// ExtensionRunner class) for pi-subagents' types only: it calls pi-subagents'
// own renderer, reads the block's parsed `view` (kind, headline, body) and
// draws that. Anything unexpected, or Tau switched off, shows pi-subagents'
// own block.

import type { Theme } from "@earendil-works/pi-coding-agent";
import { Markdown, truncateToWidth, visibleWidth, type Component, type MarkdownTheme } from "@earendil-works/pi-tui";
import { oneLine, stripControl } from "../core/text.ts";
import type { Kit } from "./design.ts";
import { OutputFrame } from "./tools.ts";

export interface NoticeView {
	/** ask, attention, reply, result or watchdog. */
	readonly kind: string;
	/** Plain words, and status words pi-subagents colours. */
	readonly headline: ReadonlyArray<string | { readonly status: string }>;
	/** The text the main agent read, shown when opened. */
	readonly body: string;
}

/** The view pi-subagents' block carries, or undefined when it is not one. */
export function noticeView(component: unknown): NoticeView | undefined {
	const view = (component as { view?: unknown } | undefined)?.view;
	if (!view || typeof view !== "object") return undefined;
	const { kind, headline, body } = view as Record<string, unknown>;
	if (typeof kind !== "string" || !Array.isArray(headline)) return undefined;
	const parts = headline as unknown[];
	if (!parts.every((p) => typeof p === "string" || (typeof p === "object" && p !== null && typeof (p as { status?: unknown }).status === "string"))) return undefined;
	return { kind, headline: parts as NoticeView["headline"], body: typeof body === "string" ? body : "" };
}

/** The colour of a status word, as pi-subagents chooses it: done, broken, or needs you. */
export function statusTone(status: string): "success" | "error" | "warning" {
	if (/complete|success|done/.test(status)) return "success";
	if (/fail|block|error|unhandled|partial|could not|rejected/.test(status)) return "error";
	return "warning";
}

const RIGHT_MARGIN = 1;
/** Notices opened with a click, by the message they show; pi's expand key resets a click. */
const clicked = new WeakMap<object, { expandedByPi: boolean; expanded: boolean }>();

export class NoticeRow implements Component {
	private readonly view: NoticeView;
	private readonly kit: () => Kit;
	private readonly expandedByPi: boolean;
	private readonly source: object;
	private readonly markdownTheme: MarkdownTheme;
	private readonly expandKey: string;

	constructor(view: NoticeView, kit: () => Kit, expandedByPi: boolean, source: object, markdownTheme: MarkdownTheme, expandKey: string) {
		this.view = view;
		this.kit = kit;
		this.expandedByPi = expandedByPi;
		this.source = source;
		this.markdownTheme = markdownTheme;
		this.expandKey = expandKey;
		const click = clicked.get(source);
		if (click && click.expandedByPi !== expandedByPi) clicked.delete(source);
	}

	private isOpen(): boolean {
		return clicked.get(this.source)?.expanded ?? this.expandedByPi;
	}

	render(width: number): string[] {
		const kit = this.kit();
		const { paint, icons } = kit;
		const body = stripControl(this.view.body).trim();
		const open = this.isOpen() && body !== "";
		// Asks and attention notices need the user (amber); results are the helpers' (violet).
		const iconPaint = this.view.kind === "result" ? paint.secondary : this.view.kind === "reply" ? paint.dim : paint.warning;
		const space = kit.iconSet === "nerd" ? "  " : " ";
		// Parts carry their own spaces ("worker ", status): fold newlines, keep those spaces.
		const fold = (text: string) => stripControl(text).replace(/\s+/g, " ");
		const headline = oneLine(
			this.view.headline.map((part) => (typeof part === "string" ? fold(part) : `\ue000${fold(part.status)}\ue001`)).join(""),
		)
			.split(/(\ue000[^\ue001]*\ue001)/)
			.map((piece) => (piece.startsWith("\ue000") ? paint[statusTone(piece.slice(1, -1))](piece.slice(1, -1)) : piece ? paint.muted(piece) : ""))
			.join("");
		const left = ` ${iconPaint(icons.agent)}${space}${headline}`;
		const hint = open || body === "" ? "" : paint.dim(this.expandKey);
		const room = Math.max(0, width - RIGHT_MARGIN - (hint ? visibleWidth(hint) + 2 : 0));
		const shown = visibleWidth(left) > room ? truncateToWidth(left, room, "…") : left;
		const line = hint ? `${shown}${" ".repeat(Math.max(2, width - RIGHT_MARGIN - visibleWidth(shown) - visibleWidth(hint)))}${hint}` : shown;
		if (!open) return [line];
		const text = new Markdown(body, 0, 0, this.markdownTheme, { color: (t: string) => paint.muted(t) });
		return [line, ...new OutputFrame(this.kit, text).render(width)];
	}

	/** A click opens or closes the notice, like a tool row. */
	handleMouse(event: { type: string; button: string; y: number }): { handled: true } | undefined {
		if (event.type !== "click" || event.button !== "left") return undefined;
		clicked.set(this.source, { expandedByPi: this.expandedByPi, expanded: !this.isOpen() });
		return { handled: true };
	}

	invalidate(): void {}
}

type Render = (source: object, options: { expanded: boolean }, theme: Theme) => unknown;

export interface NoticeHook {
	/** Tau's style; undefined (or returning undefined) leaves pi-subagents' block. */
	current: ((component: unknown, source: object, options: { expanded: boolean }, theme: Theme) => Component | undefined) | undefined;
}

const SUBAGENT_TYPE = /^subagent[-_]/;
const HOOK = Symbol.for("tau.noticeHook");

/**
 * Wraps the renderer lookups of pi's ExtensionRunner, once per process (the hook is
 * kept on the prototype, so /reload reuses it). Only pi-subagents' types are wrapped.
 */
export function installNoticeHook(proto: Record<string | symbol, unknown> | undefined): NoticeHook {
	const existing = proto?.[HOOK] as NoticeHook | undefined;
	if (existing) return existing;
	const hook: NoticeHook = { current: undefined };
	if (!proto) return hook;
	let wrapped = false;
	for (const method of ["getMessageRenderer", "getEntryRenderer"]) {
		const original = proto[method];
		if (typeof original !== "function") continue; // pi changed: leave it alone
		wrapped = true;
		proto[method] = function (this: unknown, customType: unknown) {
			const renderer = (original as (type: unknown) => unknown).call(this, customType);
			if (typeof renderer !== "function" || typeof customType !== "string" || !SUBAGENT_TYPE.test(customType)) return renderer;
			return (source: object, options: { expanded: boolean }, theme: Theme) => {
				const component = (renderer as Render)(source, options, theme);
				try {
					return hook.current?.(component, source, options, theme) ?? component;
				} catch {
					return component;
				}
			};
		};
	}
	if (wrapped) Object.defineProperty(proto, HOOK, { value: hook });
	return hook;
}
