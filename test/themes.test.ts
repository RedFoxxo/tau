import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { colorToOklch, parseColor } from "@earendil-works/pi-tui";
import { THEME_IDS, THEMES, themeById, type ThemeDef } from "../src/themes/catalogue.ts";
import { themeDocs } from "../src/themes/docs.ts";
import { piTheme, piThemeFiles, piThemeName, piThemeSetting, tauPalette, themeOfPiSetting } from "../src/themes/derive.ts";

const themesDir = join(import.meta.dirname, "..", "themes");
// Dev-only: pi does not export its theme loader or its built-in themes, so read the built files.
const piThemeDir = join(import.meta.dirname, "..", "node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme");
const { loadThemeFromPath } = (await import(`${piThemeDir}/theme.js`)) as { loadThemeFromPath(path: string, mode?: string): { appearance: string } };

test("the shipped pi theme files are exactly what the catalogue generates (run `npm run themes`)", () => {
	const files = piThemeFiles(THEMES);
	assert.deepEqual(readdirSync(themesDir).filter((f) => f.endsWith(".json")).sort(), files.map((f) => f.file).sort(), "no missing or stale files");
	for (const { file, text } of files) assert.equal(readFileSync(join(themesDir, file), "utf8"), text, `${file} is out of date`);
});

test("every pi theme sets every colour pi's own dark theme sets, and pi loads it", () => {
	const required = Object.keys((JSON.parse(readFileSync(join(piThemeDir, "dark.json"), "utf8")) as { colors: object }).colors);
	for (const theme of THEMES) {
		for (const appearance of ["dark", "light"] as const) {
			const json = piTheme(theme, appearance) as { name: string; colors: Record<string, string> };
			assert.equal(json.name, piThemeName(theme.id, appearance));
			for (const token of required) assert.match(json.colors[token] ?? "", /^#[0-9a-f]{6}$/, `${json.name}: ${token}`);
			const loaded = loadThemeFromPath(join(themesDir, `${json.name}.json`), "truecolor");
			assert.equal(loaded.appearance, appearance, `${json.name} loads as ${appearance}`);
		}
	}
});

test("ids are unique and plain, and every theme has both halves", () => {
	assert.equal(new Set(THEME_IDS).size, THEMES.length);
	assert.equal(THEME_IDS[0], "nova", "nova stays first and the default");
	for (const t of THEMES as readonly ThemeDef[]) {
		assert.match(t.id, /^[a-z][a-z-]*$/);
		assert.ok(t.dark && t.light && t.summary, t.id);
	}
	assert.deepEqual(new Set(THEMES.map((t) => t.family)), new Set(["neon", "editor", "quiet", "contrast"]));
});

const lightness = (c: string) => colorToOklch(parseColor(c)).l;

test("text reads on its background: dark themes are dark, light ones light, text far from both", () => {
	for (const t of THEMES as readonly ThemeDef[]) {
		const d = t.dark;
		const l = t.light;
		assert.ok(lightness(d.bg) < 0.35 && lightness(l.bg) > 0.8, `${t.id} backgrounds`);
		assert.ok(lightness(d.text) - lightness(d.bg) > 0.4, `${t.id} dark text` /* Solarized is the lowest, by design */);
		assert.ok(lightness(l.bg) - lightness(l.text) > 0.35, `${t.id} light text`);
	}
});

test("nova keeps its exact palette", () => {
	const nova = themeById("nova")!;
	const p = tauPalette(nova, "dark");
	assert.deepEqual(p.cyan, { kind: "oklch", l: 0.82, c: 0.12, h: 205 });
	assert.deepEqual(p.glow, { kind: "oklch", l: 0.97, c: 0.04, h: 220 });
	assert.deepEqual(tauPalette(nova, "light").violet, { kind: "oklch", l: 0.5, c: 0.2, h: 295 });
});

test("pi theme names and the light/dark setting round-trip", () => {
	assert.equal(piThemeSetting("dracula"), "tau-dracula-light/tau-dracula-dark");
	assert.equal(themeOfPiSetting("tau-dracula-light/tau-dracula-dark"), "dracula");
	assert.equal(themeOfPiSetting("tau-rose-pine-dark"), "rose-pine");
	assert.equal(themeOfPiSetting("dark"), undefined);
	assert.equal(themeOfPiSetting("tau-nope-dark"), undefined);
});

test("High Contrast: every colour clears WCAG AAA (7:1) against its background", () => {
	const lum = (h: string) => {
		const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
		return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
	};
	const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
	const t = themeById("contrast")!;
	for (const appearance of ["dark", "light"] as const) {
		const c = t[appearance] as unknown as Record<string, unknown>;
		for (const [key, value] of Object.entries(c)) {
			if (key === "bg" || typeof value !== "string") continue;
			assert.ok(ratio(value, c.bg as string) >= 7, `${appearance} ${key}: ${ratio(value, c.bg as string).toFixed(1)}:1`);
		}
	}
});

test("docs/themes.md lists exactly the shipped themes, with a preview of each half (run `npm run theme-docs` and `npm run theme-shots`)", () => {
	const docsDir = join(import.meta.dirname, "..", "docs");
	assert.equal(readFileSync(join(docsDir, "themes.md"), "utf8"), themeDocs());
	const shots = readdirSync(join(docsDir, "themes")).sort();
	assert.deepEqual(shots, THEME_IDS.flatMap((id) => [`${id}-dark.svg`, `${id}-light.svg`]).sort());
});

test("every theme keeps the colour jobs apart: you and what's active, the assistant, okay, needs you, broke", () => {
	const lab = (c: string) => {
		const { l, c: ch, h } = colorToOklch(parseColor(c));
		const r = (h * Math.PI) / 180;
		return [l, ch * Math.cos(r), ch * Math.sin(r)] as const;
	};
	const distance = (a: string, b: string) => {
		const [x, y] = [lab(a), lab(b)];
		return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
	};
	const failures: string[] = [];
	for (const t of THEMES as readonly ThemeDef[]) {
		for (const appearance of ["dark", "light"] as const) {
			const c = t[appearance];
			const jobs: Record<string, string> = { accent: c.accent, assistant: c.secondary, okay: c.success ?? c.green, "needs you": c.warning ?? c.yellow, broke: c.error ?? c.red };
			const names = Object.keys(jobs);
			for (let i = 0; i < names.length; i++) {
				for (let j = i + 1; j < names.length; j++) {
					const [a, b] = [names[i]!, names[j]!];
					// The gradient pair may be soft (quiet themes); every other pair must read apart.
					const min = a === "accent" && b === "assistant" ? 0.035 : 0.07;
					const d = distance(jobs[a]!, jobs[b]!);
					if (d < min) failures.push(`${t.id}-${appearance}: ${a} ~ ${b} (${d.toFixed(3)})`);
				}
			}
		}
	}
	assert.deepEqual(failures, []);
});
