// The theme catalogue as Markdown (docs/themes.md), so the docs list exactly
// the themes Tau ships. A test keeps the file in sync.

import { colorToHex, parseColor } from "@earendil-works/pi-tui";
import { THEMES, type ThemeDef, type ThemeFamily } from "./catalogue.ts";
import { piThemeName, piThemeSetting } from "./derive.ts";

const FAMILIES: ReadonlyArray<{ family: ThemeFamily; title: string; intro: string }> = [
	{ family: "neon", title: "Neon", intro: "Tau's own: a two-colour gradient (brand, spinner, context bar) on a deep background, in the style of nova." },
	{ family: "editor", title: "Editor palettes", intro: "Faithful ports of well-known editor themes. Colours come from each original; Tau only derives the panels and tints from them." },
	{ family: "quiet", title: "Quiet", intro: "Little colour and soft contrast, for long sessions." },
	{ family: "contrast", title: "High contrast", intro: "Readability first: every colour clears WCAG AAA (7:1) against its background." },
];

const hex = (value: string) => colorToHex(parseColor(value));

export function themeDocs(): string {
	const themes = THEMES as readonly ThemeDef[];
	const out: string[] = [
		"# Themes",
		"",
		"<!-- Generated from src/themes/catalogue.ts by `npm run theme-docs`; edit the catalogue, not this file. -->",
		"",
		`Tau ships ${themes.length} themes, each with a dark and a light half. A theme colours`,
		"everything: Tau's own parts (header, dock, tool rows, editor frame, footer,",
		"gradients) and, through a matching pi theme, the chat itself (text,",
		"Markdown, code highlighting, diffs, message backgrounds).",
		"",
		"## Choose a theme",
		"",
		"- `/tau <name>`, for example `/tau dracula`, or **Theme** in `/tau` settings.",
		`- Tau also sets pi's theme to the theme's pair, for example \`${piThemeSetting("dracula")}\`,`,
		"  saved in `~/.pi/agent/settings.json`. pi then picks the light or dark half",
		"  from your terminal's appearance at every start. Choosing a theme switches",
		"  the half that matches the current pi theme right away (the terminal's",
		"  appearance, unless you had picked a fixed theme against it).",
		"- This replaces your own pi theme. The first time, Tau tells you what it",
		"  was, so you can pick it again in pi's `/settings`. pi's `/settings`",
		"  shows the new theme after `/reload`.",
		"- To keep your own pi theme, turn off **Theme: pi's colours too** in `/tau`",
		"  (`\"piTheme\": false` in `tau.json`). Tau's parts still follow the theme,",
		"  light or dark with your pi theme.",
		"- The pi themes are also listed in pi's own `/settings` → Theme, as",
		"  `tau-<name>-dark` and `tau-<name>-light`.",
		"- After updating Tau, run `/reload` so pi loads new or changed themes.",
		"",
		"pi does not paint the terminal's own background. For the full look, set",
		"your terminal's background to the theme's colour listed below; the",
		"panels and tints are mixed from it.",
		"",
		"The previews use Unicode icons; with a Nerd Font you get Tau's default",
		"Nerd icons.",
		"",
	];
	for (const { family, title, intro } of FAMILIES) {
		out.push(`## ${title}`, "", intro, "");
		for (const t of themes.filter((x) => x.family === family)) {
			out.push(`### ${t.name}`, "");
			out.push(`\`/tau ${t.id}\` · ${t.summary}`, "");
			if (t.origin) out.push(`Port of [${t.origin.name}](${t.origin.url}).`, "");
			out.push(
				"| | Dark | Light |",
				"|---|---|---|",
				`| Terminal background | \`${hex(t.dark.bg)}\` | \`${hex(t.light.bg)}\` |`,
				`| Gradient | \`${hex(t.dark.accent)}\` → \`${hex(t.dark.secondary)}\` | \`${hex(t.light.accent)}\` → \`${hex(t.light.secondary)}\` |`,
				`| pi theme | \`${piThemeName(t.id, "dark")}\` | \`${piThemeName(t.id, "light")}\` |`,
				"",
				`<img src="themes/${t.id}-dark.svg" alt="${t.name}, dark" width="49%"> <img src="themes/${t.id}-light.svg" alt="${t.name}, light" width="49%">`,
				"",
			);
		}
	}
	out.push(
		"## Removed looks",
		"",
		"The `calm`, `bold` and `mono` looks are gone; a `tau.json` that still names",
		"one falls back to nova with a warning. `mono` was the only colourless look:",
		"on terminals without true colour Tau's palettes are approximated to 256",
		"colours, and High Contrast is the most legible choice there.",
		"",
		"## Add or change a theme",
		"",
		"1. Edit `src/themes/catalogue.ts`: a theme is a dark and a light set of",
		"   about a dozen colours (background, text, muted, dim, the two gradient",
		"   colours and seven hues), plus optional code colours.",
		"2. `npm run themes` writes the pi theme files to `themes/`.",
		"3. `npm run theme-shots` draws the previews in `docs/themes/` (and",
		"   `-- <name> --png <dir>` to look at PNGs; needs `rsvg-convert`).",
		"4. `npm run theme-docs` rewrites this page.",
		"5. `npm test` checks that the files are in sync, that pi loads every theme,",
		"   and that text reads on its background.",
		"",
		"Palette credits: Tokyo Night (enkia), Catppuccin, Dracula and Alucard,",
		"Nord (Arctic Ice Studio), Gruvbox (morhetz), Rosé Pine, Kanagawa",
		"(rebelot), Everforest (sainnhe), One Dark and One Light (Atom), Solarized",
		"(Ethan Schoonover). All are published under the MIT licence.",
		"",
	);
	return out.join("\n");
}
