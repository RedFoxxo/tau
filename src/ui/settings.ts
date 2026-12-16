// /tau settings overlay, built on pi's SettingsList so keys, search and mouse
// behave like pi's own settings.

import { getSettingsListTheme, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { SettingsList, type SettingItem } from "@earendil-works/pi-tui";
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
	context: "Context meter",
	tokens: "Tokens",
	cache: "Cache hit",
	cost: "Cost",
	timer: "Run timer",
	lastRun: "Last run speed",
	statuses: "Extension statuses",
};

function toggle(value: boolean): string {
	return value ? ON : OFF;
}

export function settingsItems(config: TauConfig): SettingItem[] {
	return [
		{ id: "enabled", label: "Tau interface", currentValue: toggle(config.enabled), values: [ON, OFF] },
		{
			id: "preset",
			label: "Look",
			description: "nova: gradients and pills · calm: quiet lines · bold: heavy frames · mono: grayscale",
			currentValue: config.preset,
			values: [...PRESETS],
		},
		{
			id: "icons",
			label: "Icons",
			description: "nerd needs a Nerd Font; ascii works everywhere",
			currentValue: config.icons,
			values: [...ICON_SETS],
		},
		{ id: "header", label: "Header", description: "pi restores the built-in header", currentValue: config.header, values: [...HEADERS] },
		{ id: "editor.modeLabel", label: "Editor: model and thinking", currentValue: toggle(config.editor.modeLabel), values: [ON, OFF] },
		{
			id: "editor.spinnerInBorder",
			label: "Editor: spinner in border",
			description: "Applies to new editors (after /reload or a new session)",
			currentValue: toggle(config.editor.spinnerInBorder),
			values: [ON, OFF],
		},
		{
			id: "editor.contextBar",
			label: "Editor: context bar",
			description: "Context use and the compaction point in the box's bottom border",
			currentValue: toggle(config.editor.contextBar),
			values: [ON, OFF],
		},
		...FOOTER_SEGMENTS.map((key) => ({
			id: `footer.${key}`,
			label: `Footer: ${SEGMENT_LABELS[key]}`,
			...(key === "model" ? { description: "The model is already shown on the editor box" } : {}),
			...(key === "context" ? { description: "The context bar is already in the editor box" } : {}),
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
