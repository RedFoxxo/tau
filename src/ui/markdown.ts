// Display-only Markdown styling for the transcript (pi.registerMarkdownTransformer).
// pi renders the returned Markdown itself; Tau only rewrites a few constructs
// into pre-styled lines that pi passes through untouched:
//
//   ## Findings          →  ▍Findings                (accent bar, bold)
//   > **Note:** …        →  ┃ ⓘ Note / ┃ …            (callout with a coloured bar)
//   ```ts … ```          →  a solid block with a "ts" label, at the full width
//   `npm test`           →  a small chip on the code background
//
// Pre-styled lines start with an escape sequence, so Markdown can't read them
// as headings or lists, and Markdown characters inside code are escaped with a
// backslash (pi removes the backslash when it renders). The saved session and
// the model's context never see any of this.

import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

export interface MarkdownStyle {
	readonly accent: (s: string) => string;
	readonly secondary: (s: string) => string;
	readonly warning: (s: string) => string;
	readonly info: (s: string) => string;
	readonly dim: (s: string) => string;
	readonly bold: (s: string) => string;
	/** Background escape for code blocks and chips. */
	readonly codeBg: string;
	/** Syntax-highlighted lines of `code` (one per source line). */
	readonly highlight: (code: string, lang: string | undefined) => string[];
	readonly icons: { readonly note: string; readonly warning: string; readonly tip: string; readonly user: string };
	/** Space after an icon (Nerd Font icons need two). */
	readonly gap: (icon: string) => string;
}

const BG_RESET = "\x1b[49m";
const ANSI = /\x1b\[[0-9;]*m/g;
const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w#+.-]*)\s*$/;
const HEADING = /^(#{1,3})\s+(.+?)\s*#*\s*$/;
const CALLOUT = /^>\s*(?:\*\*(Note|Warning|Tip|Important|Caution):?\*\*:?|\[!(NOTE|WARNING|TIP|IMPORTANT|CAUTION)\])\s*(.*)$/i;
/** Inline code made only of characters that are safe outside a code span. */
const CHIP = /(^|[^`])`([\w .:/@=+,()#-]{1,40})`(?!`)/g;

/** The transcript Markdown with Tau's styling applied. */
export function styleMarkdown(markdown: string, width: number, style: MarkdownStyle): string {
	const lines = markdown.split("\n");
	const out: string[] = [];
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;

		const fence = FENCE.exec(line);
		if (fence) {
			const close = findClosingFence(lines, i + 1, fence[1]!);
			if (close < 0) {
				out.push(...lines.slice(i)); // still streaming: leave it to pi
				break;
			}
			// Its own block: an empty line above and below, or Markdown would join it to the text around it.
			if (out.length > 0 && out[out.length - 1]!.trim() !== "") out.push("");
			out.push(...codeBlock(lines.slice(i + 1, close).join("\n"), fence[2] || undefined, width, style));
			if (close + 1 < lines.length && lines[close + 1]!.trim() !== "") out.push("");
			i = close;
			continue;
		}

		const heading = HEADING.exec(line);
		if (heading) {
			const level = heading[1]!.length;
			const tone = level <= 2 ? style.accent : style.secondary;
			out.push(`${tone("▍")} ${style.bold(tone(heading[2]!))}`);
			if ((lines[i + 1] ?? "").trim() !== "") out.push(""); // breathing room under the heading
			continue;
		}

		const callout = CALLOUT.exec(line);
		if (callout) {
			const body: string[] = [callout[3] ?? ""];
			while (i + 1 < lines.length && /^>/.test(lines[i + 1]!)) body.push(lines[++i]!.replace(/^>\s?/, ""));
			out.push(...calloutLines((callout[1] ?? callout[2]!).toLowerCase(), body.join(" ").trim(), width, style));
			continue;
		}

		// Non-breaking spaces, so pi never wraps inside a chip (its background would run to the line's end).
		out.push(line.replace(CHIP, (_m, before: string, code: string) => `${before}${style.codeBg}\u00a0${code.replaceAll(" ", "\u00a0")}\u00a0${BG_RESET}`));
	}
	return out.join("\n");
}

/** A first line that renders as plain text: no list, heading, quote, code, table, HTML or rule. */
const PLAIN_START = /^\s*(?:[-*+]\s|\d+[.)]\s|#|>|```|~~~|\||<|$|(?:[-=_*]\s*){3,}$)/;

/**
 * "you · 13:31" in pi's user block. pi's padding rows above and below can't be
 * changed, so the label saves a line where it can: at the right edge of a
 * short, plain first line. Otherwise it gets a line of its own above the text.
 */
export function userHeader(markdown: string, time: string, style: MarkdownStyle, width: number): string {
	const label = `${style.accent(style.icons.user)}${style.gap(style.icons.user)}${style.accent("you")}${style.dim(` · ${time}`)}`;
	const [first = "", ...rest] = markdown.split("\n");
	// Measured on the raw Markdown, which is never narrower than what pi draws, so the label always fits.
	const room = width - visibleWidth(first) - visibleWidth(label);
	if (!PLAIN_START.test(first) && room >= 2) {
		// Non-breaking spaces: Markdown would collapse ordinary ones.
		return [`${first.trimEnd()}${"\u00a0".repeat(room + (first.length - first.trimEnd().length))}${label}`, ...rest].join("\n");
	}
	// Its own paragraph, so pi puts one empty line under it, like under Claude's header.
	return `${label}\n\n${markdown}`;
}

function findClosingFence(lines: readonly string[], from: number, opener: string): number {
	const closer = new RegExp(`^ {0,3}${opener[0] === "`" ? "`" : "~"}{${opener.length},}\\s*$`);
	for (let i = from; i < lines.length; i++) if (closer.test(lines[i]!)) return i;
	return -1;
}

/**
 * The code on its own background, padded like the user's block: an empty row
 * on top (with the language at its right edge) and one at the bottom.
 */
function codeBlock(code: string, lang: string | undefined, width: number, style: MarkdownStyle): string[] {
	const inner = Math.max(4, width - 2);
	const row = (content: string) => {
		const pad = Math.max(0, inner - visibleWidth(content));
		return `${style.codeBg} ${escapeMarkdown(content)}${" ".repeat(pad)} ${BG_RESET}`;
	};
	const label = lang ?? "code";
	const top = `${style.codeBg} ${" ".repeat(Math.max(0, inner - label.length))}${escapeMarkdown(style.dim(label))} ${BG_RESET}`;
	const out = [top];
	for (const line of style.highlight(code.replace(/\t/g, "  "), lang)) {
		// Each wrapped part keeps the background: re-open it after any reset inside.
		for (const part of wrapTextWithAnsi(line, inner)) out.push(row(part.replaceAll(BG_RESET, `${BG_RESET}${style.codeBg}`)));
	}
	out.push(row(""));
	return out;
}

const CALLOUT_KIND: Record<string, { title: string; tone: keyof Pick<MarkdownStyle, "info" | "warning" | "accent">; icon: "note" | "warning" | "tip" }> = {
	note: { title: "Note", tone: "info", icon: "note" },
	important: { title: "Important", tone: "info", icon: "note" },
	tip: { title: "Tip", tone: "accent", icon: "tip" },
	warning: { title: "Warning", tone: "warning", icon: "warning" },
	caution: { title: "Caution", tone: "warning", icon: "warning" },
};

function calloutLines(kind: string, text: string, width: number, style: MarkdownStyle): string[] {
	const k = CALLOUT_KIND[kind] ?? CALLOUT_KIND.note!;
	const tone = style[k.tone];
	const bar = tone("┃");
	const icon = style.icons[k.icon];
	const out = [`${bar} ${tone(`${icon}${style.gap(icon)}${k.title}`)}`];
	for (const part of wrapTextWithAnsi(text, Math.max(10, width - 2))) out.push(`${bar} ${part}`);
	return out;
}

/** Backslash-escape Markdown punctuation outside escape sequences, so pi shows code as written. */
function escapeMarkdown(styled: string): string {
	let out = "";
	let last = 0;
	for (const m of styled.matchAll(ANSI)) {
		out += escapeText(styled.slice(last, m.index)) + m[0];
		last = m.index! + m[0].length;
	}
	return out + escapeText(styled.slice(last));
}

// "[", "(" and ")" stay as they are: pi reads \( and \[ as maths delimiters.
// Escaping "]" alone is enough to stop link syntax such as arr[i](j).
function escapeText(text: string): string {
	return text.replace(/[\\`*_{}\]#+\-.!|<>&~]/g, "\\$&");
}
