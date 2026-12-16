// Prints Tau's chrome with pi's real theme colours, without starting pi.
// Usage: npm run preview -- [calm|bold|mono|all] [unicode|nerd|ascii] [dark|light|/path/theme.json]

import { join } from "node:path";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { defaultConfig, ICON_SETS, PRESETS, type IconSet, type Preset } from "../src/core/config.ts";
import { Perf } from "../src/core/perf.ts";
import { getKit } from "../src/ui/design.ts";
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
const themePath = themeArg.endsWith(".json") ? themeArg : join(import.meta.dirname, themeDir, `${themeArg}.json`);
const theme = loadThemeFromPath(themePath, "truecolor");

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
	const kit = getKit(theme, preset, icons);
	const state = liveState();
	const tui = { terminal: { rows: 40, columns: width }, requestRender() {} };

	const header = new TauHeader(theme, () => config, measure, "1.10.0", state);
	const editor = new TauEditor(
		tui as never,
		{ borderColor: theme.getThinkingBorderColor("high"), selectList: {} } as never,
		{} as never,
		{ config: () => config, kit: () => kit, thinking: () => "high", model: () => ({ provider: state.modelProvider, id: state.modelId! }), context: () => state.context, compactionAt: () => state.compactionAt, isWorking: () => false },
	);
	editor.focused = true;
	editor.setText("Refactor the footer so the context meter sits next to the model");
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
	console.log("");
	for (const line of editor.render(width)) console.log(line);
	for (const line of footer.render(width)) console.log(line);
	console.log("");
}
