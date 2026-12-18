// /tau keys: a cheatsheet of Tau's keys and commands in one panel. pi's own
// /hotkeys lists every key (Tau's under "Extensions"); this one adds the
// commands and what each key does in Tau, with the current dock size.

import { keyText, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { TauConfig } from "../core/config.ts";
import { getKit, type Kit } from "./design.ts";
import { renderPanel } from "./panel.ts";

const KEY_WIDTH = 14;

/** The cheatsheet's lines, grouped: dock, chat, run, commands. */
export function keysContent(kit: Kit, config: TauConfig, expandKey = "Ctrl+O"): string[] {
	const { paint } = kit;
	const heading = (text: string) => paint.secondary(text);
	const row = (key: string, what: string) => `${paint.accent(key.padEnd(KEY_WIDTH))}${paint.text(what)}`;
	return [
		heading("Dock"),
		row("Alt+V", `Dock size: compact → normal → full (now ${config.dockSize})`),
		row("Alt+A", "Agent inspector: every subagent, its steps; steer and stop"),
		"",
		heading("Chat"),
		row(expandKey, "Expand or collapse tool output and memory details"),
		row("click", "Expand or collapse one tool row"),
		"",
		heading("Run"),
		row(config.editor.doubleEscape ? "Esc Esc" : "Esc", "Stop the answer"),
		"",
		heading("Commands"),
		row("/tau", "Settings (saved to ~/.pi/agent/tau.json)"),
		row("/tau keys", "This list"),
		row("/tau on|off", "Switch Tau on or off"),
		row("/hotkeys", "All of pi's keys"),
	];
}

/** Shows the cheatsheet as an overlay; any key closes it. */
export async function openKeys(ctx: ExtensionContext, getConfig: () => TauConfig): Promise<void> {
	await ctx.ui.custom<void>(
		(_tui, theme, _keybindings, done) => ({
			render(width: number): string[] {
				const config = getConfig();
				const kit = getKit(theme, config.preset, config.icons);
				const title = `${kit.paint.brand(`${kit.icons.brand} tau`)}${kit.paint.dim(" · keys")}`;
				return renderPanel([...keysContent(kit, config, keyText("app.tools.expand")), "", kit.paint.dim("Any key closes this")], width, title, kit, theme);
			},
			handleInput(): void {
				done();
			},
			invalidate(): void {},
		}),
		{ overlay: true, overlayOptions: { anchor: "center", width: "60%", minWidth: 64, maxHeight: "90%" } },
	);
}
