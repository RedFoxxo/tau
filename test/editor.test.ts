import assert from "node:assert/strict";
import { test } from "node:test";
import { THEME_IDS } from "../src/themes/catalogue.ts";
import { CURSOR_MARKER, visibleWidth } from "@earendil-works/pi-tui";
import { defaultConfig, type Preset } from "../src/core/config.ts";
import { getKit } from "../src/ui/design.ts";
import { TauEditor } from "../src/ui/editor.ts";
import type { ContextSnapshot } from "../src/ui/state.ts";
import { fakeTheme } from "./fixtures.ts";

const strip = (s: string) => s.replaceAll(CURSOR_MARKER, "").replace(/\x1b\[[0-9;]*m/g, "");
const MODEL = { provider: "anthropic-team", id: "claude-opus-5-5" };

interface Opts {
	working?: boolean;
	rows?: number;
	model?: { provider?: string; id: string };
	context?: ContextSnapshot;
	compactionAt?: number;
	contextBar?: boolean;
}

let armed = 0;

function editor(preset: Preset = "nova", opts: Opts = {}) {
	const config = { ...defaultConfig(), preset, icons: "unicode" as const };
	config.editor = { ...config.editor, contextBar: opts.contextBar ?? true };
	const tui = { terminal: { rows: opts.rows ?? 40, columns: 80 }, requestRender() {} };
	const editorTheme = { borderColor: (s: string) => s, selectList: {} };
	const keys = { matches: (data: string, action: string) => data === "\x1b" && action === "app.interrupt" };
	return new TauEditor(tui as never, editorTheme as never, keys as never, {
		config: () => config,
		kit: () => getKit(fakeTheme(), preset, "unicode"),
		thinking: () => "high",
		model: () => opts.model,
		context: () => opts.context,
		compactionAt: () => opts.compactionAt,
		isWorking: () => opts.working ?? false,
		armEscape: (until: number) => {
			armed = until;
		},
		escapeArmedUntil: () => armed,
	});
}

test("draws a closed box at exactly the requested width", () => {
	for (const preset of THEME_IDS) {
		const ed = editor(preset, { model: MODEL, context: { percent: 42, tokens: 420_000, window: 1_000_000 }, compactionAt: 680_000 });
		ed.setText("first line\nsecond line");
		const box = getKit(fakeTheme(), preset, "unicode").lines.box;
		for (const width of [8, 20, 40, 60, 140]) {
			const lines = ed.render(width).map(strip);
			assert.ok(lines[0]!.startsWith(box.tl) && lines[0]!.endsWith(box.tr), `${preset} top @${width}`);
			assert.ok(lines.at(-1)!.startsWith(box.bl) && lines.at(-1)!.endsWith(box.br), `${preset} bottom @${width}`);
			for (const line of lines.slice(1, -1)) {
				assert.ok(line.startsWith(`${box.v} `) && line.endsWith(box.v), `${preset} rail @${width}: ${line}`);
			}
			for (const line of ed.render(width)) assert.equal(visibleWidth(line), width, `${preset} @${width}`);
		}
	}
});

test("labels the top border with provider / model · thinking", () => {
	const ed = editor("nova", { model: MODEL });
	ed.setText("hi");
	assert.match(strip(ed.render(80)[0]!), /^╭─ ◆ anthropic-team \/ claude-opus-5-5 · ✦ high ─+╮$/);
});

test("narrow boxes drop thinking, then provider, then shorten the model", () => {
	const ed = editor("nova", { model: MODEL });
	ed.setText("hi");
	assert.match(strip(ed.render(48)[0]!), /^╭─ ◆ anthropic-team \/ claude-opus-5-5 ─+╮$/);
	assert.match(strip(ed.render(30)[0]!), /^╭─ ◆ claude-opus-5-5 ─+╮$/);
	assert.match(strip(ed.render(16)[0]!), /^╭─ ◆ cla.*… ─╮$/);
});

test("shows bash mode when the prompt starts with !", () => {
	const ed = editor("nova", { model: MODEL });
	ed.setText("!ls");
	assert.match(strip(ed.render(80)[0]!), /\$ bash/);
});

test("the bottom border carries the context bar and compaction marker", () => {
	const ed = editor("nova", { context: { percent: 42, tokens: 420_000, window: 1_000_000 }, compactionAt: 680_000 });
	ed.setText("hi");
	const bottom = strip(ed.render(80).at(-1)!);
	assert.match(bottom, /^╰─ ━+╸?─*┃─* 420k \/ 1M · 42% ─╯$/);
	const markerAt = bottom.indexOf("┃") - 3;
	const cells = 80 - 7 - "420k / 1M · 42%".length;
	assert.ok(Math.abs(markerAt / cells - 0.68) < 0.03, `marker near 68%: ${markerAt}/${cells}`);
});

test("context bar falls back to numbers only, then a plain border", () => {
	const ed = editor("nova", { context: { percent: 42, tokens: 420_000, window: 1_000_000 } });
	ed.setText("hi");
	assert.doesNotMatch(strip(ed.render(24).at(-1)!), /━/);
	const off = editor("nova", { contextBar: false, context: { percent: 42, tokens: 420_000, window: 1_000_000 } });
	off.setText("hi");
	assert.match(strip(off.render(60).at(-1)!), /^╰─+╯$/);
});

test("keeps the cursor marker inside the box", () => {
	const ed = editor();
	ed.focused = true;
	ed.setText("abc");
	const content = ed.render(30).find((l) => l.includes(CURSOR_MARKER));
	assert.ok(content);
	assert.equal(visibleWidth(content), 30);
	assert.ok(strip(content).startsWith("│ abc"));
});

test("shows scroll hints on both borders", () => {
	const ed = editor("nova", { rows: 10, context: { percent: 10, tokens: 100_000, window: 1_000_000 } });
	ed.setText(Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n"));
	const lines = ed.render(60).map(strip);
	assert.match(lines[0]!, /↑ \d+ more ─╮$/);
	ed.setText(Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n"));
	// Cursor at the end: nothing hidden below; move up to hide lines below.
	for (let i = 0; i < 19; i++) ed.handleInput("\x1b[A");
	assert.match(strip(ed.render(60).at(-1)!), /↓ \d+ more · /);
});

test("nova paints the frame as a gradient", () => {
	const ed = editor("nova", { model: MODEL });
	ed.setText("hi");
	const top = ed.render(80)[0]!;
	assert.ok(new Set(top.match(/\x1b\[38;2;[0-9;]+m/g)).size > 10);
});

test("narrow widths fall back to pi's plain editor", () => {
	const ed = editor();
	ed.setText("x");
	assert.doesNotMatch(ed.render(6).map(strip).join(""), /[╭╮╰╯]/);
});

test("the label stays while working: no spinner in the border by default", () => {
	const ed = editor("nova", { model: MODEL, working: true });
	ed.setText("hi");
	assert.match(strip(ed.render(80)[0]!), /anthropic-team \/ claude-opus-5-5/);
});

test("while working the first Esc only arms; the second goes through to pi", () => {
	armed = 0;
	const ed = editor("nova", { working: true });
	let interrupted = 0;
	ed.onEscape = () => interrupted++;
	const esc = "\x1b";
	ed.handleInput(esc);
	assert.equal(interrupted, 0, "first press arms");
	assert.ok(armed > Date.now());
	ed.handleInput(esc);
	assert.equal(interrupted, 1, "second press stops");
});
