import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { applySetting, defaultConfig, diffFromDefaults, loadConfig, nextDockSize, parseConfig, saveConfig } from "../src/core/config.ts";

test("missing config gives defaults without warnings", () => {
	const { config, warnings } = parseConfig(undefined);
	assert.deepEqual(config, defaultConfig());
	assert.deepEqual(warnings, []);
});

test("valid values merge over defaults", () => {
	const { config, warnings } = parseConfig({ preset: "dracula", footer: { cost: false }, editor: { modeLabel: false } });
	assert.equal(config.preset, "dracula");
	assert.equal(config.footer.cost, false);
	assert.equal(config.footer.cwd, true);
	assert.equal(config.editor.modeLabel, false);
	assert.deepEqual(warnings, []);
});

test("the removed looks (calm, bold, mono) fall back to nova with one warning", () => {
	for (const preset of ["calm", "bold", "mono"]) {
		const { config, warnings } = parseConfig({ preset });
		assert.equal(config.preset, "nova");
		assert.equal(warnings.length, 1);
		assert.match(warnings[0]!, new RegExp(`${preset} look was removed`));
	}
});

test("choosing a theme also sets pi's theme unless turned off", () => {
	assert.equal(defaultConfig().piTheme, true);
	assert.equal(parseConfig({ piTheme: false }).config.piTheme, false);
	assert.equal(applySetting(defaultConfig(), "piTheme", "off").piTheme, false);
});

test("invalid values fall back and warn", () => {
	const { config, warnings } = parseConfig({ preset: "neon", enabled: "yes", footer: [] });
	assert.equal(config.preset, "nova");
	assert.equal(config.enabled, true);
	assert.equal(warnings.length, 3);
	assert.equal(parseConfig("nope").warnings.length, 1);
});

test("save and load round-trip; broken JSON warns", () => {
	const dir = mkdtempSync(join(tmpdir(), "tau-"));
	const path = join(dir, "nested", "tau.json");
	const config = applySetting(defaultConfig(), "icons", "ascii");
	saveConfig(path, config);
	assert.deepEqual(loadConfig(path).config, config);
	writeFileSync(path, "{ broken");
	const broken = loadConfig(path);
	assert.deepEqual(broken.config, defaultConfig());
	assert.equal(broken.warnings.length, 1);
	assert.ok(readFileSync(path, "utf8").includes("broken"));
});

test("applySetting changes one field and never mutates the input", () => {
	const base = defaultConfig();
	assert.equal(applySetting(base, "enabled", "off").enabled, false);
	assert.equal(applySetting(base, "preset", "nord").preset, "nord");
	assert.equal(applySetting(base, "preset", "bogus").preset, "nova");
	assert.equal(applySetting(base, "footer.cost", "off").footer.cost, false);
	assert.equal(applySetting(base, "footer.nope", "off").footer.cost, true);
	assert.equal(applySetting(base, "editor.spinnerInBorder", "off").editor.spinnerInBorder, false);
	assert.deepEqual(base, defaultConfig());
});

test("saves only values that differ from the defaults", () => {
	assert.deepEqual(diffFromDefaults(defaultConfig()), {});
	const changed = applySetting(applySetting(defaultConfig(), "preset", "gruvbox"), "footer.cost", "off");
	assert.deepEqual(diffFromDefaults(changed), { preset: "gruvbox", footer: { cost: false } });
	const dir = mkdtempSync(join(tmpdir(), "tau-"));
	const path = join(dir, "tau.json");
	saveConfig(path, changed);
	assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { preset: "gruvbox", footer: { cost: false } });
	assert.deepEqual(loadConfig(path).config, changed);
});

test("dock size: normal by default, saved when changed, invalid values warned", () => {
	assert.equal(defaultConfig().dockSize, "normal");
	assert.equal(applySetting(defaultConfig(), "dockSize", "compact").dockSize, "compact");
	assert.equal(applySetting(defaultConfig(), "dockSize", "huge").dockSize, "normal");
	assert.deepEqual(diffFromDefaults(applySetting(defaultConfig(), "dockSize", "full")), { dockSize: "full" });
	const parsed = parseConfig({ dockSize: "tiny" });
	assert.equal(parsed.config.dockSize, "normal");
	assert.ok(parsed.warnings.some((w) => /dockSize/.test(w)));
	assert.equal(parseConfig({ dockSize: "compact" }).config.dockSize, "compact");
});

test("next dock size cycles compact → normal → full → compact", () => {
	assert.equal(nextDockSize("compact"), "normal");
	assert.equal(nextDockSize("normal"), "full");
	assert.equal(nextDockSize("full"), "compact");
});

test("/tau no longer offers settings that were dismissed", async () => {
	const { settingsItems } = await import("../src/ui/settings.ts");
	const ids = settingsItems(defaultConfig()).map((i) => i.id);
	for (const gone of ["editor.spinnerInBorder", "editor.contextBar", "footer.model", "footer.timer", "footer.tokens", "footer.cache", "footer.lastRun", "footer.statuses"]) {
		assert.ok(!ids.includes(gone), gone);
	}
	for (const kept of ["enabled", "preset", "icons", "header", "dockSize", "editor.modeLabel", "editor.doubleEscape", "footer.cwd", "footer.branch", "footer.cost", "footer.cacheTimer", "footer.context"]) {
		assert.ok(ids.includes(kept), kept);
	}
});

test("thinking is shown by default and can be hidden in /tau", async () => {
	assert.equal(defaultConfig().showThinking, true);
	assert.equal(applySetting(defaultConfig(), "showThinking", "off").showThinking, false);
	assert.deepEqual(diffFromDefaults(applySetting(defaultConfig(), "showThinking", "off")), { showThinking: false });
	assert.equal(parseConfig({ showThinking: false }).config.showThinking, false);
	const { settingsItems } = await import("../src/ui/settings.ts");
	const item = settingsItems(defaultConfig()).find((i) => i.id === "showThinking");
	assert.ok(item, "offered in /tau");
	assert.equal(item.currentValue, "on");
});
