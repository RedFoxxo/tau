// Prints Tau's chrome with pi's real theme colours, without starting pi.
// Usage: npm run preview -- [<theme>|all] [unicode|nerd|ascii] [dark|light|/path/theme.json]
// dark or light uses the theme's own pi theme (themes/tau-<theme>-<appearance>.json).

import { join } from "node:path";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { defaultConfig, ICON_SETS, PRESETS, type IconSet, type Preset } from "../src/core/config.ts";
import { Perf } from "../src/core/perf.ts";
import { getKit } from "../src/ui/design.ts";
import { TauDock } from "../src/ui/dock.ts";
import { TauEditor } from "../src/ui/editor.ts";
import { TauFooter } from "../src/ui/footer.ts";
import { TauHeader } from "../src/ui/header.ts";
import { liveState } from "../test/fixtures.ts";

// Dev-only: pi does not export its theme loader, so import the built file directly.
const themeDir = "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme";
const { loadThemeFromPath } = (await import(`${themeDir}/theme.js`)) as {
	loadThemeFromPath(path: string, mode?: string): import("@earendil-works/pi-coding-agent").Theme;
};

const args = process.argv.slice(2);
const presetArg = args.find((a) => a === "all" || (PRESETS as readonly string[]).includes(a)) ?? "all";
const icons = (args.find((a) => (ICON_SETS as readonly string[]).includes(a)) ?? "nerd") as IconSet;
const themeArg = args.find((a) => a === "dark" || a === "light" || a.endsWith(".json")) ?? "dark";
/** pi's theme for a Tau theme: its own generated pair, or the file given. */
const piThemeFor = (preset: string) =>
	loadThemeFromPath(themeArg.endsWith(".json") ? themeArg : join(import.meta.dirname, "..", "themes", `tau-${preset}-${themeArg}.json`), "truecolor");

const width = Number(process.env.COLUMNS) || Math.min(process.stdout.columns || 100, 160);
const measure = { width: visibleWidth, truncate: (p: string, w: number) => truncateToWidth(p, w) };
const presets: Preset[] = presetArg === "all" ? [...PRESETS] : [presetArg as Preset];

if (args.includes("settings")) {
	// Same items and theme as /tau, rendered inside the panel at a typical overlay width.
	const { getSettingsListTheme, initTheme } = await import("@earendil-works/pi-coding-agent");
	initTheme(themeArg.endsWith(".json") ? undefined : themeArg, false);
	const { SettingsList } = await import("@earendil-works/pi-tui");
	const { settingsItems } = await import("../src/ui/settings.ts");
	const { renderPanel } = await import("../src/ui/panel.ts");
	const config = { ...defaultConfig(), preset: presets[0] ?? "nova", icons };
	const theme = piThemeFor(config.preset);
	const kit = getKit(theme, config.preset, icons);
	const panelWidth = Math.max(64, Math.floor(width * 0.6));
	const list = new SettingsList(settingsItems(config), 14, getSettingsListTheme(), () => {}, () => {}, { enableSearch: true });
	const title = `${kit.paint.brand(`${kit.icons.brand} tau`)}${kit.paint.dim(" · settings")}`;
	const content = [...list.render(panelWidth - 6), "", kit.paint.dim("Saved to ~/.pi/agent/tau.json")];
	for (const line of renderPanel(content, panelWidth, title, kit, theme)) console.log(line);
	process.exit(0);
}

for (const preset of presets) {
	const config = { ...defaultConfig(), preset, icons };
	const theme = piThemeFor(preset);
	const kit = getKit(theme, preset, icons);
	const state = liveState();
	const tui = { terminal: { rows: 40, columns: width }, requestRender() {} };

	const header = new TauHeader(theme, () => config, measure, "1.10.0", state);
	const editor = new TauEditor(
		tui as never,
		{ borderColor: theme.getThinkingBorderColor("high"), selectList: {} } as never,
		{} as never,
		{ config: () => config, kit: () => kit, thinking: () => "high", model: () => ({ provider: state.modelProvider, id: state.modelId! }), context: () => state.context, compactionAt: () => state.compactionAt, isWorking: () => false, armEscape: () => {}, escapeArmedUntil: () => 0 },
	);
	editor.focused = true;
	editor.setText("Refactor the footer so the context meter sits next to the model");
	const footerDeps = () => ({
		state,
		config: () => config,
		footerData: { getGitBranch: () => "main", getExtensionStatuses: () => new Map<string, string>() },
		measure,
		perf: new Perf(),
		home: "/home/me",
		now: () => 0,
		wallNow: () => 1_000_000,
	});
	const footer = new TauFooter(theme, {
		state,
		config: () => config,
		footerData: { getGitBranch: () => "main", getExtensionStatuses: () => new Map([["bg", "⏵ 2 tasks"]]) },
		measure,
		perf: new Perf(),
		home: "/home/me",
		now: () => 0,
		wallNow: () => 1_000_000,
	});

	console.log(theme.fg("dim", `── ${preset} · ${icons} ${"─".repeat(Math.max(0, width - preset.length - icons.length - 7))}`));
	for (const line of header.render(width)) console.log(line);
	console.log(theme.fg("muted", " …conversation…"));
	const dock = new TauDock(theme, {
		config: () => config,
		statuses: () => new Map([["sub", "subagent worker · Mobile outdated-app gate"]]),
		tasks: () => [
			{ id: "a", name: "npm test", command: "npm test", status: "running", startTime: 1_000_000 - 41_000, isAgent: false, seen: false },
			{ id: "b", name: "lint", command: "lint", status: "failed", exitCode: 1, startTime: 990_000, endTime: 993_000, isAgent: false, seen: false },
		],
		todos: () => [
			{ id: 1, subject: "Scaffold the repo", status: "completed" },
			{ id: 2, subject: "Draw todos in the dock", status: "in_progress" },
			{ id: 3, subject: "Flame and snowflake cache icons", status: "pending" },
			{ id: 4, subject: "Slim gradient context bar", status: "pending" },
		],
		now: () => 1_000_000,
	});
	for (const line of dock.render(width)) console.log(line);
	for (const line of editor.render(width)) console.log(line);
	for (const line of footer.render(width)) console.log(line);
	if (args.includes("working")) {
		// Three moments of the working line, to see the shimmer move.
		state.runStartedAt = 0;
		for (const ms of [12_000, 12_240, 12_480]) {
			state.bump();
			const f = new TauFooter(theme, { ...footerDeps(), now: () => ms });
			console.log(f.render(width)[1]);
		}
		state.cacheClock = { activeAt: 0, ttlMs: 300_000 };
		state.bump();
		console.log(new TauFooter(theme, footerDeps()).render(width)[0]);
	}
	console.log("");
}
