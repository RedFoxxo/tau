import assert from "node:assert/strict";
import { test } from "node:test";
import { THEME_IDS } from "../src/themes/catalogue.ts";
import { visibleWidth } from "@earendil-works/pi-tui";
import { getKit } from "../src/ui/design.ts";
import { renderPanel } from "../src/ui/panel.ts";
import { fakeTheme } from "./fixtures.ts";

const theme = fakeTheme();

test("panel lines are exactly the requested width", () => {
	for (const preset of THEME_IDS) {
		const kit = getKit(theme, preset, "nerd");
		const content = ["short", "a much longer line that will have to be truncated somewhere", "\x1b[1mbold\x1b[0m tail"];
		for (const width of [8, 20, 64, 120]) {
			for (const line of renderPanel(content, width, "τ tau · settings", kit, theme)) {
				assert.equal(visibleWidth(line), width, `${preset} @${width}: ${JSON.stringify(line)}`);
			}
		}
	}
});

test("background survives resets inside content", () => {
	const kit = getKit(theme, "nova", "nerd");
	const [, , line] = renderPanel(["\x1b[1mbold\x1b[0m tail"], 40, "", kit, theme);
	const bg = kit.fx!.bgAnsi(kit.fx!.palette.panelBg);
	assert.ok(line!.includes(`\x1b[0m${bg}`), "background re-applied after reset");
});

test("panel is closed: rounded corners top and bottom", () => {
	const kit = getKit(theme, "nova", "nerd");
	const lines = renderPanel(["x"], 30, "title", kit, theme).map((l) => l.replace(/\x1b\[[0-9;]*m/g, ""));
	assert.match(lines[0]!, /^╭─ title ─+╮$/);
	assert.match(lines.at(-1)!, /^╰─+╯$/);
	assert.equal(lines.length, 5);
});
