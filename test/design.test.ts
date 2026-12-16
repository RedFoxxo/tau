import assert from "node:assert/strict";
import { test } from "node:test";
import { brandIcon, getKit } from "../src/ui/design.ts";
import { fakeTheme } from "./fixtures.ts";

const CLAUDE = "\u{ec82}";
const OPENAI = "\u{ec81}";
const GOOGLE = "\u{e7f0}";
const COPILOT = "\u{f4b8}";
const SPARKLE = "\u{ec10}";

test("brandIcon picks the model's brand", () => {
	assert.equal(brandIcon("nerd", "anthropic-team", "claude-opus-5-5"), CLAUDE);
	assert.equal(brandIcon("nerd", "openrouter", "anthropic/claude-sonnet-4"), CLAUDE);
	assert.equal(brandIcon("nerd", "openai", "gpt-5"), OPENAI);
	assert.equal(brandIcon("nerd", "azure", "o3-mini"), OPENAI);
	assert.equal(brandIcon("nerd", "openai-codex", "codex-mini"), OPENAI);
	assert.equal(brandIcon("nerd", "google", "gemini-2.5-pro"), GOOGLE);
	assert.equal(brandIcon("nerd", "ollama", "gemma3"), GOOGLE);
	assert.equal(brandIcon("nerd", "github-copilot", "some-model"), COPILOT);
	assert.equal(brandIcon("nerd", "ollama", "qwen3-coder"), SPARKLE);
	assert.equal(brandIcon("nerd", undefined, "proto-1"), SPARKLE, "o-series match must not hit words like 'proto'");
});

test("non-nerd icon sets keep their plain model glyph", () => {
	assert.equal(brandIcon("unicode", "anthropic", "claude-opus-5-5"), "◆");
	assert.equal(brandIcon("ascii", "openai", "gpt-5"), "*");
});

test("thin nerd icons get one space, wide ones two, plain icons one", () => {
	const nerd = getKit(fakeTheme(), "nova", "nerd");
	assert.equal(nerd.gap(nerd.icons.thinking), " ", "bulb");
	assert.equal(nerd.gap(nerd.icons.branch), " ", "branch");
	assert.equal(nerd.gap(nerd.icons.latency), " ", "hourglass");
	assert.equal(nerd.gap(nerd.icons.cacheWarm), " ", "flame");
	assert.equal(nerd.gap(nerd.icons.cacheCold), " ", "snowflake");
	assert.equal(nerd.gap(nerd.icons.cwd), "  ", "folder");
	assert.equal(nerd.gap(nerd.icons.status), nerd.gap(nerd.icons.cwd), "status dot spaced like the folder");
	assert.equal(nerd.gap(nerd.icons.ready), "  ", "check circle");
	assert.equal(nerd.gap(CLAUDE), "  ", "claude logo");
	assert.equal(nerd.gap("●"), " ", "ordinary symbols get one space");
	const plain = getKit(fakeTheme(), "nova", "unicode");
	assert.equal(plain.gap(plain.icons.cwd), " ");
});
