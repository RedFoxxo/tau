// Draws one small scene per theme and appearance (a message, code, tool rows,
// the dock, the editor and the footer) with the theme's own pi theme, and
// saves it as SVG for docs/themes.md: docs/themes/<id>-<appearance>.svg.
// Usage: npm run theme-shots [-- <theme>...] [--png <dir>]   (PNG needs rsvg-convert)

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { colorToHex, parseColor, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { defaultConfig } from "../src/core/config.ts";
import { Perf } from "../src/core/perf.ts";
import { THEMES, type ThemeDef } from "../src/themes/catalogue.ts";
import { getKit } from "../src/ui/design.ts";
import { TauDock } from "../src/ui/dock.ts";
import { TauEditor } from "../src/ui/editor.ts";
import { TauFooter } from "../src/ui/footer.ts";
import { NoticeRow } from "../src/ui/notices.ts";
import { toolRow, toolStatus } from "../src/ui/tools.ts";
import { liveState } from "../test/fixtures.ts";

// Dev-only: pi does not export its theme loader, so import the built file directly.
const themeDir = "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme";
type PiTheme = import("@earendil-works/pi-coding-agent").Theme;
const { loadThemeFromPath } = (await import(`${themeDir}/theme.js`)) as { loadThemeFromPath(path: string, mode?: string): PiTheme };

const WIDTH = 96;
const root = join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const pngAt = args.includes("--png") ? args[args.indexOf("--png") + 1] : undefined;
const only = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--png");
const themes = (THEMES as readonly ThemeDef[]).filter((t) => only.length === 0 || only.includes(t.id));
const outDir = join(root, "docs", "themes");
mkdirSync(outDir, { recursive: true });

function scene(def: ThemeDef, theme: PiTheme): string[] {
	const config = { ...defaultConfig(), preset: def.id as never, icons: "unicode" as const };
	const kit = getKit(theme, config.preset, "unicode");
	const fx = kit.fx;
	const t = (token: Parameters<PiTheme["fg"]>[0], text: string) => theme.fg(token, text);
	const pad = (line: string, width: number) => line + " ".repeat(Math.max(0, width - visibleWidth(line)));
	const lines: string[] = [];

	// The user's message on its band, then the answer.
	lines.push(theme.bg("userMessageBg", pad(t("userMessageText", "  Keep the todo list short when the dock is full size"), WIDTH)));
	lines.push("");
	lines.push(`  ${t("text", "Done. In ")}${t("mdCode", "full")}${t("text", " size the finished todos fold into one line; ")}${t("mdLink", "docs/themes.md")}${t("text", " has more.")}`);
	lines.push("");
	// A code block, coloured by the theme's syntax tokens on Tau's code background.
	const code = [
		`${t("syntaxComment", "// 8 of 17 finished")}`,
		`${t("syntaxKeyword", "const")} ${t("syntaxVariable", "done")} ${t("syntaxOperator", "=")} ${t("syntaxVariable", "todos")}${t("syntaxPunctuation", ".")}${t("syntaxFunction", "filter")}${t("syntaxPunctuation", "((")}${t("syntaxVariable", "t")}${t("syntaxPunctuation", ":")} ${t("syntaxType", "Todo")}${t("syntaxPunctuation", ")")} ${t("syntaxOperator", "=>")} ${t("syntaxVariable", "t")}${t("syntaxPunctuation", ".")}${t("syntaxVariable", "status")} ${t("syntaxOperator", "===")} ${t("syntaxString", '"completed"')}${t("syntaxPunctuation", ");")}`,
		`${t("syntaxKeyword", "return")} ${t("syntaxVariable", "done")}${t("syntaxPunctuation", ".")}${t("syntaxVariable", "length")} ${t("syntaxOperator", "/")} ${t("syntaxNumber", "17")}${t("syntaxPunctuation", ";")}`,
	];
	const codeBg = fx.bgAnsi(fx.palette.codeBg);
	for (const line of code) lines.push(`  ${codeBg} ${pad(line, WIDTH - 6)} \x1b[49m`);
	lines.push("");
	lines.push(`  ${t("toolDiffAdded", "+ if (size === \"full\") return view.all;")}`);
	lines.push(`  ${t("toolDiffRemoved", "- if (view.more > 0) lines.push(more);")}`);
	lines.push("");
	// Tool rows: two done, one running (its icon mid-breath).
	lines.push(toolRow(kit, "read", "src/ui/dock.ts", toolStatus(kit, { isPartial: false, isError: false, durationMs: 4, lines: 333 }), WIDTH));
	lines.push(toolRow(kit, "edit", "src/ui/dock.ts · 2 edits", toolStatus(kit, { isPartial: false, isError: false, durationMs: 12 }), WIDTH));
	lines.push(toolRow(kit, "bash", "npm test", toolStatus(kit, { isPartial: true, isError: false }), WIDTH, false, 600));
	lines.push("");
	// A pi-subagents notice, as Tau draws it.
	const notice = { kind: "attention", headline: ["worker ", { status: "needs attention" }], body: "Which branch should I use?" };
	lines.push(...new NoticeRow(notice, () => kit, false, {}, {} as never, "ctrl+o").render(WIDTH));
	lines.push("");

	const now = 1_000_000;
	const dock = new TauDock(theme, {
		config: () => ({ ...config, dockSize: "normal" }),
		statuses: () => new Map(),
		tasks: () => undefined,
		todos: () => [
			{ id: 1, subject: "Collect the reviews", status: "completed" },
			{ id: 2, subject: "Fold finished todos into one line", status: "in_progress" },
			{ id: 3, subject: "Pulse the running tool's icon", status: "pending" },
			{ id: 4, subject: "Write the theme catalogue", status: "pending" },
		],
		agents: () => [
			{ key: "a", agent: "worker", task: "Port the Nord palette", model: "sonnet-5-5", startedAt: now - 92_000, tokens: 18_000, now: { tool: "read", target: "src/themes/catalogue.ts" } },
			{ key: "b", agent: "reviewer", task: "Review the dock change", model: "sonnet-5-5", startedAt: now - 41_000, tokens: 9_000 },
		],
		now: () => now,
	});
	lines.push(...dock.render(WIDTH));

	const state = liveState();
	const tui = { terminal: { rows: 40, columns: WIDTH }, requestRender() {} };
	const editor = new TauEditor(
		tui as never,
		{ borderColor: theme.getThinkingBorderColor("high"), selectList: {} } as never,
		{} as never,
		{ config: () => config, kit: () => kit, thinking: () => "high", model: () => ({ provider: state.modelProvider, id: state.modelId! }), context: () => state.context, compactionAt: () => state.compactionAt, isWorking: () => false, armEscape: () => {}, escapeArmedUntil: () => 0 },
	);
	editor.focused = false;
	editor.setText("Try every theme with /tau <name>");
	lines.push(...editor.render(WIDTH));
	const footer = new TauFooter(theme, {
		state,
		config: () => config,
		footerData: { getGitBranch: () => "main", getExtensionStatuses: () => new Map<string, string>() },
		measure: { width: visibleWidth, truncate: (p: string, w: number) => truncateToWidth(p, w) },
		perf: new Perf(),
		home: "/home/me",
		now: () => 0,
		wallNow: () => now,
	} as never);
	lines.push(...footer.render(WIDTH));
	return lines;
}

// ---- ANSI to SVG: one rect per background run, one text per foreground run ----

const CELL = 8.4;
const LINE = 19;
const FONT = 14;
const PAD = 18;

interface Style {
	fg?: string;
	bg?: string;
	bold: boolean;
	dim: boolean;
	italic: boolean;
}

const hex2 = (n: number) => n.toString(16).padStart(2, "0");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function applySgr(style: Style, params: number[]): void {
	for (let i = 0; i < params.length; i++) {
		const p = params[i]!;
		if (p === 0) Object.assign(style, { fg: undefined, bg: undefined, bold: false, dim: false, italic: false });
		else if (p === 1) style.bold = true;
		else if (p === 2) style.dim = true;
		else if (p === 3) style.italic = true;
		else if (p === 22) style.bold = style.dim = false;
		else if (p === 23) style.italic = false;
		else if (p === 39) style.fg = undefined;
		else if (p === 49) style.bg = undefined;
		else if ((p === 38 || p === 48) && params[i + 1] === 2) {
			const color = `#${hex2(params[i + 2]!)}${hex2(params[i + 3]!)}${hex2(params[i + 4]!)}`;
			if (p === 38) style.fg = color;
			else style.bg = color;
			i += 4;
		}
	}
}

function toSvg(lines: readonly string[], bg: string, fg: string): string {
	const cols = Math.max(...lines.map((l) => visibleWidth(l)));
	const width = Math.ceil(cols * CELL + PAD * 2);
	const height = Math.ceil(lines.length * LINE + PAD * 2);
	const out: string[] = [];
	const rects: string[] = [];
	lines.forEach((raw, row) => {
		// Only colours matter here: drop cursor markers, links and other escape codes.
		const line = raw.replace(/\x1b[_\]P^][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;?]*[A-Za-ln-z]/g, "").replace(/[\x00-\x08\x0b-\x1a\x1c-\x1f\x7f]/g, "");
		const style: Style = { bold: false, dim: false, italic: false };
		let col = 0;
		const y = PAD + row * LINE;
		for (const part of line.split(/(\x1b\[[0-9;]*m)/)) {
			const sgr = part.match(/^\x1b\[([0-9;]*)m$/);
			if (sgr) {
				applySgr(style, (sgr[1] || "0").split(";").map(Number));
				continue;
			}
			if (!part) continue;
			const w = visibleWidth(part);
			if (style.bg) rects.push(`<rect x="${(PAD + col * CELL).toFixed(1)}" y="${y}" width="${(w * CELL).toFixed(1)}" height="${LINE}" fill="${style.bg}"/>`);
			if (part.trim()) {
				const attrs = [
					`x="${(PAD + col * CELL).toFixed(1)}"`,
					`y="${y + LINE - 5}"`,
					`fill="${style.fg ?? fg}"`,
					style.bold ? `font-weight="bold"` : "",
					style.italic ? `font-style="italic"` : "",
					style.dim ? `fill-opacity="0.6"` : "",
					`textLength="${(w * CELL).toFixed(1)}"`,
					`lengthAdjust="spacingAndGlyphs"`,
				].filter(Boolean);
				out.push(`<text ${attrs.join(" ")}>${esc(part)}</text>`);
			}
			col += w;
		}
	});
	return [
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
		`<rect width="100%" height="100%" rx="10" fill="${bg}"/>`,
		...rects,
		`<g font-family="'JetBrains Mono','Cascadia Mono','DejaVu Sans Mono',Menlo,Consolas,monospace" font-size="${FONT}" xml:space="preserve">`,
		...out,
		"</g>",
		"</svg>",
		"",
	].join("\n");
}

for (const def of themes) {
	for (const appearance of ["dark", "light"] as const) {
		const theme = loadThemeFromPath(join(root, "themes", `tau-${def.id}-${appearance}.json`), "truecolor");
		const colors = def[appearance];
		const svg = toSvg(scene(def, theme), `#${colorHex(colors.bg)}`, `#${colorHex(colors.text)}`);
		const file = join(outDir, `${def.id}-${appearance}.svg`);
		writeFileSync(file, svg);
		if (pngAt) {
			mkdirSync(pngAt, { recursive: true });
			execFileSync("rsvg-convert", ["-o", join(pngAt, `${def.id}-${appearance}.png`), file]);
		}
	}
}
console.log(`wrote ${themes.length * 2} previews to docs/themes/`);

/** A catalogue colour (#rrggbb or oklch()) as hex without the #. */
function colorHex(value: string): string {
	return colorToHex(parseColor(value)).slice(1);
}
