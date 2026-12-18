// /tau settings overlay, built on pi's SettingsList so keys, search and mouse
// behave like pi's own settings.

import { getSettingsListTheme, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { SettingsList, type SettingItem } from "@earendil-works/pi-tui";
import { THEMES } from "../themes/catalogue.ts";
import { getKit } from "./design.ts";
import { renderPanel } from "./panel.ts";
import { applySetting, FOOTER_SEGMENTS, HEADERS, ICON_SETS, PRESETS, type FooterSegment, type TauConfig } from "../core/config.ts";

/** Columns the panel uses for borders and padding. */
const PANEL_CHROME = 6;
const ON = "on";
const OFF = "off";

const SEGMENT_LABELS: Record<FooterSegment, string> = {
	cwd: "Working directory",
	branch: "Git branch",
	session: "Session name",
	model: "Model",
	context: "Context bar",
	cost: "Cost",
	cacheTimer: "Cache expiry",
	timer: "Status line (ready / working)",
	statuses: "Extension statuses",
	tokens: "Details: tokens in/out",
	cache: "Details: cache hit %",
	lastRun: "Details: last reply",
};

/** Footer settings that were dismissed: the model is on the box, the status line always shows, the details row and statuses moved. */
const HIDDEN_SEGMENTS = new Set<FooterSegment>(["model", "timer", "tokens", "cache", "lastRun", "statuses"]);

/** "neon: nova, synthwave … · editor: tokyo-night … · …", from the catalogue. */
const THEME_GROUPS = `${(["neon", "editor", "quiet", "contrast"] as const).map((f) => `${f}: ${THEMES.filter((t) => t.family === f).map((t) => t.id).join(", ")}`).join(" · ")} · also /tau <name>`;

function toggle(value: boolean): string {
	return value ? ON : OFF;
}

export function settingsItems(config: TauConfig): SettingItem[] {
	return [
		{ id: "enabled", label: "Tau interface", currentValue: toggle(config.enabled), values: [ON, OFF] },
		{
			id: "preset",
			label: "Theme",
			description: THEME_GROUPS,
			currentValue: config.preset,
			values: [...PRESETS],
		},
		{
			id: "piTheme",
			label: "Theme: pi's colours too",
			description: "Choosing a theme also sets pi's theme (chat, Markdown, code) to match, light or dark with the terminal",
			currentValue: toggle(config.piTheme),
			values: [ON, OFF],
		},
		{
			id: "icons",
			label: "Icons",
			description: "nerd needs a Nerd Font; ascii works everywhere",
			currentValue: config.icons,
			values: [...ICON_SETS],
		},
		{ id: "header", label: "Header", description: "pi restores the built-in header", currentValue: config.header, values: [...HEADERS] },
		{
			id: "dockSize",
			label: "Dock: size",
			description: "Agents, todos and tasks above the editor: one line each, a few lines, or everything (Alt+V)",
			currentValue: config.dockSize,
			values: ["compact", "normal", "full"],
		},
		{
			id: "showThinking",
			label: "Chat: thinking",
			description: "Show the model's thinking in the chat (Ctrl+T collapses it too)",
			currentValue: toggle(config.showThinking),
			values: [ON, OFF],
		},
		{ id: "editor.modeLabel", label: "Editor: model and thinking", currentValue: toggle(config.editor.modeLabel), values: [ON, OFF] },
		{
			id: "editor.doubleEscape",
			label: "Editor: Esc twice to stop",
			description: "While the agent works, one Esc arms and a second one stops",
			currentValue: toggle(config.editor.doubleEscape),
			values: [ON, OFF],
		},
		// Dismissed segments keep their default behaviour but are no longer offered here.
		...FOOTER_SEGMENTS.filter((key) => !HIDDEN_SEGMENTS.has(key)).map((key) => ({
			id: `footer.${key}`,
			label: `Footer: ${SEGMENT_LABELS[key]}`,
			
			currentValue: toggle(config.footer[key]),
			values: [ON, OFF],
		})),
	];
}

export async function openSettings(
	ctx: ExtensionContext,
	getConfig: () => TauConfig,
	onChange: (next: TauConfig) => void,
): Promise<void> {
	await ctx.ui.custom<void>(
		(tui, theme, _keybindings, done) => {
			const list = new SettingsList(
				settingsItems(getConfig()),
				14,
				getSettingsListTheme(),
				(id, value) => {
					onChange(applySetting(getConfig(), id, value));
					tui.requestRender();
				},
				() => done(),
				{ enableSearch: true },
			);
			return {
				render(width: number): string[] {
					const config = getConfig();
					const kit = getKit(theme, config.preset, config.icons);
					const title = `${kit.paint.brand(`${kit.icons.brand} tau`)}${kit.paint.dim(" · settings")}`;
					const content = [
						...list.render(Math.max(1, width - PANEL_CHROME)),
						"",
						kit.paint.dim("Saved to ~/.pi/agent/tau.json"),
					];
					return renderPanel(content, width, title, kit, theme);
				},
				handleInput(data: string): void {
					list.handleInput(data);
					tui.requestRender();
				},
				invalidate(): void {
					list.invalidate();
				},
			};
		},
		{ overlay: true, overlayOptions: { anchor: "center", width: "60%", minWidth: 64, maxHeight: "90%" } },
	);
}
