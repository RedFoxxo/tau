import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultConfig } from "../src/core/config.ts";
import { getKit } from "../src/ui/design.ts";
import { keysContent } from "../src/ui/keys.ts";
import { fakeTheme } from "./fixtures.ts";

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const kit = getKit(fakeTheme(), "nova", "nerd");

test("the cheatsheet lists Tau's keys and commands, with the current dock size", () => {
	const text = keysContent(kit, { ...defaultConfig(), dockSize: "compact" }).map(plain).join("\n");
	for (const expected of [
		/Alt\+V +Dock size: compact → normal → full \(now compact\)/,
		/Alt\+A +Agent inspector: every subagent/,
		/Ctrl\+O +Expand or collapse tool output and memory details/,
		/Esc Esc +Stop the answer/,
		/\/tau +Settings/,
		/\/tau keys +This list/,
		/\/hotkeys +All of pi's keys/,
	]) {
		assert.match(text, expected);
	}
});

test("with a single Esc to stop, the sheet says so", () => {
	const config = defaultConfig();
	config.editor.doubleEscape = false;
	assert.match(keysContent(kit, config).map(plain).join("\n"), /Esc +Stop the answer/);
	assert.doesNotMatch(keysContent(kit, config).map(plain).join("\n"), /Esc Esc/);
});
