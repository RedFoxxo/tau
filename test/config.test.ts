import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { applySetting, defaultConfig, loadConfig, parseConfig, saveConfig } from "../src/core/config.ts";

test("missing config gives defaults without warnings", () => {
	const { config, warnings } = parseConfig(undefined);
	assert.deepEqual(config, defaultConfig());
	assert.deepEqual(warnings, []);
});

test("valid values merge over defaults", () => {
	const { config, warnings } = parseConfig({ preset: "bold", footer: { cost: false }, editor: { modeLabel: false } });
	assert.equal(config.preset, "bold");
	assert.equal(config.footer.cost, false);
	assert.equal(config.footer.cwd, true);
	assert.equal(config.editor.modeLabel, false);
	assert.deepEqual(warnings, []);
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
	assert.equal(applySetting(base, "preset", "mono").preset, "mono");
	assert.equal(applySetting(base, "preset", "bogus").preset, "nova");
	assert.equal(applySetting(base, "footer.cache", "off").footer.cache, false);
	assert.equal(applySetting(base, "footer.nope", "off").footer.cache, true);
	assert.equal(applySetting(base, "editor.spinnerInBorder", "off").editor.spinnerInBorder, false);
	assert.deepEqual(base, defaultConfig());
});
