# Themes

<!-- Generated from src/themes/catalogue.ts by `npm run theme-docs`; edit the catalogue, not this file. -->

Tau ships 19 themes, each with a dark and a light half. A theme colours
everything: Tau's own parts (header, dock, tool rows, editor frame, footer,
gradients) and, through a matching pi theme, the chat itself (text,
Markdown, code highlighting, diffs, message backgrounds).

## Choose a theme

- `/tau <name>`, for example `/tau dracula`, or **Theme** in `/tau` settings.
- Tau also sets pi's theme to the theme's pair, for example `tau-dracula-light/tau-dracula-dark`,
  saved in `~/.pi/agent/settings.json`. pi then picks the light or dark half
  from your terminal's appearance at every start. Choosing a theme switches
  the half that matches the current pi theme right away (the terminal's
  appearance, unless you had picked a fixed theme against it).
- This replaces your own pi theme. The first time, Tau tells you what it
  was, so you can pick it again in pi's `/settings`. pi's `/settings`
  shows the new theme after `/reload`.
- To keep your own pi theme, turn off **Theme: pi's colours too** in `/tau`
  (`"piTheme": false` in `tau.json`). Tau's parts still follow the theme,
  light or dark with your pi theme.
- The pi themes are also listed in pi's own `/settings` → Theme, as
  `tau-<name>-dark` and `tau-<name>-light`.
- After updating Tau, run `/reload` so pi loads new or changed themes.

pi does not paint the terminal's own background. For the full look, set
your terminal's background to the theme's colour listed below; the
panels and tints are mixed from it.

The previews use Unicode icons; with a Nerd Font you get Tau's default
Nerd icons.

## Neon

Tau's own: a two-colour gradient (brand, spinner, context bar) on a deep background, in the style of nova.

### Nova

`/tau nova` · Tau's signature: cyan into violet on deep indigo.

| | Dark | Light |
|---|---|---|
| Terminal background | `#0f111a` | `#f9fafe` |
| Gradient | `#4ddae9` → `#a884ff` | `#008399` → `#703dc6` |
| pi theme | `tau-nova-dark` | `tau-nova-light` |

<img src="themes/nova-dark.svg" alt="Nova, dark" width="49%"> <img src="themes/nova-light.svg" alt="Nova, light" width="49%">

### Synthwave

`/tau synthwave` · An 80s sunset: hot pink into orange over midnight purple.

| | Dark | Light |
|---|---|---|
| Terminal background | `#1a1026` | `#fbf3ff` |
| Gradient | `#ff4fd8` → `#ff9e3d` | `#d4169f` → `#d9690a` |
| pi theme | `tau-synthwave-dark` | `tau-synthwave-light` |

<img src="themes/synthwave-dark.svg" alt="Synthwave, dark" width="49%"> <img src="themes/synthwave-light.svg" alt="Synthwave, light" width="49%">

### Vapor

`/tau vapor` · Vaporwave: bubblegum pink and electric cyan on dusk violet.

| | Dark | Light |
|---|---|---|
| Terminal background | `#191428` | `#f8f4ff` |
| Gradient | `#ff71ce` → `#01cdfe` | `#d0279b` → `#0084b0` |
| pi theme | `tau-vapor-dark` | `tau-vapor-light` |

<img src="themes/vapor-dark.svg" alt="Vapor, dark" width="49%"> <img src="themes/vapor-light.svg" alt="Vapor, light" width="49%">

### Aurora

`/tau aurora` · Northern lights: luminous green into teal over polar night.

| | Dark | Light |
|---|---|---|
| Terminal background | `#0b1418` | `#f2fbf7` |
| Gradient | `#7cf29c` → `#2ec4d6` | `#0f9f5a` → `#0b8494` |
| pi theme | `tau-aurora-dark` | `tau-aurora-light` |

<img src="themes/aurora-dark.svg" alt="Aurora, dark" width="49%"> <img src="themes/aurora-light.svg" alt="Aurora, light" width="49%">

### Ember

`/tau ember` · Glowing coals: amber into flame red on charcoal.

| | Dark | Light |
|---|---|---|
| Terminal background | `#17110e` | `#fdf6ef` |
| Gradient | `#ffb347` → `#ff5e3a` | `#c76a00` → `#c8361d` |
| pi theme | `tau-ember-dark` | `tau-ember-light` |

<img src="themes/ember-dark.svg" alt="Ember, dark" width="49%"> <img src="themes/ember-light.svg" alt="Ember, light" width="49%">

### Glacier

`/tau glacier` · Ice light: pale cyan into deep blue over a cold night.

| | Dark | Light |
|---|---|---|
| Terminal background | `#0c1220` | `#f3f8ff` |
| Gradient | `#a5f3fc` → `#5b8cff` | `#0a7fa1` → `#2f55d4` |
| pi theme | `tau-glacier-dark` | `tau-glacier-light` |

<img src="themes/glacier-dark.svg" alt="Glacier, dark" width="49%"> <img src="themes/glacier-light.svg" alt="Glacier, light" width="49%">

## Editor palettes

Faithful ports of well-known editor themes. Colours come from each original; Tau only derives the panels and tints from them.

### Tokyo Night

`/tau tokyo-night` · Neon city lights at night; the Day variant for light terminals.

Port of [Tokyo Night by enkia](https://github.com/enkia/tokyo-night-vscode-theme).

| | Dark | Light |
|---|---|---|
| Terminal background | `#1a1b26` | `#e1e2e7` |
| Gradient | `#7aa2f7` → `#bb9af7` | `#2e7de9` → `#9854f1` |
| pi theme | `tau-tokyo-night-dark` | `tau-tokyo-night-light` |

<img src="themes/tokyo-night-dark.svg" alt="Tokyo Night, dark" width="49%"> <img src="themes/tokyo-night-light.svg" alt="Tokyo Night, light" width="49%">

### Catppuccin

`/tau catppuccin` · Soothing pastels: Mocha for dark, Latte for light.

Port of [Catppuccin](https://catppuccin.com/palette).

| | Dark | Light |
|---|---|---|
| Terminal background | `#1e1e2e` | `#eff1f5` |
| Gradient | `#cba6f7` → `#f5c2e7` | `#8839ef` → `#ea76cb` |
| pi theme | `tau-catppuccin-dark` | `tau-catppuccin-light` |

<img src="themes/catppuccin-dark.svg" alt="Catppuccin, dark" width="49%"> <img src="themes/catppuccin-light.svg" alt="Catppuccin, light" width="49%">

### Dracula

`/tau dracula` · The classic dark theme, with its official light sibling Alucard.

Port of [Dracula](https://draculatheme.com/spec).

| | Dark | Light |
|---|---|---|
| Terminal background | `#282a36` | `#fffbeb` |
| Gradient | `#bd93f9` → `#ff79c6` | `#644ac9` → `#a3144d` |
| pi theme | `tau-dracula-dark` | `tau-dracula-light` |

<img src="themes/dracula-dark.svg" alt="Dracula, dark" width="49%"> <img src="themes/dracula-light.svg" alt="Dracula, light" width="49%">

### Nord

`/tau nord` · Arctic frost blues on polar night; Snow Storm for light.

Port of [Nord by Arctic Ice Studio](https://www.nordtheme.com/docs/colors-and-palettes).

| | Dark | Light |
|---|---|---|
| Terminal background | `#2e3440` | `#eceff4` |
| Gradient | `#88c0d0` → `#81a1c1` | `#5e81ac` → `#3f7f8c` |
| pi theme | `tau-nord-dark` | `tau-nord-light` |

<img src="themes/nord-dark.svg" alt="Nord, dark" width="49%"> <img src="themes/nord-light.svg" alt="Nord, light" width="49%">

### Gruvbox

`/tau gruvbox` · Retro groove: warm, earthy, easy on the eyes.

Port of [Gruvbox by morhetz](https://github.com/morhetz/gruvbox).

| | Dark | Light |
|---|---|---|
| Terminal background | `#282828` | `#fbf1c7` |
| Gradient | `#fabd2f` → `#fe8019` | `#b57614` → `#af3a03` |
| pi theme | `tau-gruvbox-dark` | `tau-gruvbox-light` |

<img src="themes/gruvbox-dark.svg" alt="Gruvbox, dark" width="49%"> <img src="themes/gruvbox-light.svg" alt="Gruvbox, light" width="49%">

### Rosé Pine

`/tau rose-pine` · All natural pine, faux fur and a bit of soho vibes; Dawn for light.

Port of [Rosé Pine](https://rosepinetheme.com/palette).

| | Dark | Light |
|---|---|---|
| Terminal background | `#191724` | `#faf4ed` |
| Gradient | `#c4a7e7` → `#ebbcba` | `#907aa9` → `#d7827e` |
| pi theme | `tau-rose-pine-dark` | `tau-rose-pine-light` |

<img src="themes/rose-pine-dark.svg" alt="Rosé Pine, dark" width="49%"> <img src="themes/rose-pine-light.svg" alt="Rosé Pine, light" width="49%">

### Kanagawa

`/tau kanagawa` · Inspired by Hokusai's Great Wave: Wave for dark, Lotus for light.

Port of [Kanagawa by rebelot](https://github.com/rebelot/kanagawa.nvim).

| | Dark | Light |
|---|---|---|
| Terminal background | `#1f1f28` | `#f2ecbc` |
| Gradient | `#7e9cd8` → `#957fb8` | `#4d699b` → `#624c83` |
| pi theme | `tau-kanagawa-dark` | `tau-kanagawa-light` |

<img src="themes/kanagawa-dark.svg" alt="Kanagawa, dark" width="49%"> <img src="themes/kanagawa-light.svg" alt="Kanagawa, light" width="49%">

### Everforest

`/tau everforest` · A green, forest-calm palette that is gentle on the eyes.

Port of [Everforest by sainnhe](https://github.com/sainnhe/everforest).

| | Dark | Light |
|---|---|---|
| Terminal background | `#2d353b` | `#fdf6e3` |
| Gradient | `#a7c080` → `#83c092` | `#8da101` → `#35a77c` |
| pi theme | `tau-everforest-dark` | `tau-everforest-light` |

<img src="themes/everforest-dark.svg" alt="Everforest, dark" width="49%"> <img src="themes/everforest-light.svg" alt="Everforest, light" width="49%">

### One

`/tau one` · Atom's One Dark and One Light.

Port of [One Dark / One Light from Atom](https://github.com/atom/atom/tree/master/packages/one-dark-syntax).

| | Dark | Light |
|---|---|---|
| Terminal background | `#282c34` | `#fafafa` |
| Gradient | `#61afef` → `#c678dd` | `#4078f2` → `#a626a4` |
| pi theme | `tau-one-dark` | `tau-one-light` |

<img src="themes/one-dark.svg" alt="One, dark" width="49%"> <img src="themes/one-light.svg" alt="One, light" width="49%">

### Solarized

`/tau solarized` · Ethan Schoonover's precise sixteen colours, dark and light.

Port of [Solarized by Ethan Schoonover](https://ethanschoonover.com/solarized/).

| | Dark | Light |
|---|---|---|
| Terminal background | `#002b36` | `#fdf6e3` |
| Gradient | `#268bd2` → `#2aa198` | `#268bd2` → `#2aa198` |
| pi theme | `tau-solarized-dark` | `tau-solarized-light` |

<img src="themes/solarized-dark.svg" alt="Solarized, dark" width="49%"> <img src="themes/solarized-light.svg" alt="Solarized, light" width="49%">

## Quiet

Little colour and soft contrast, for long sessions.

### Fog

`/tau fog` · Soft blue-greys with a hint of colour; nothing shouts.

| | Dark | Light |
|---|---|---|
| Terminal background | `#1c1f24` | `#eef0f3` |
| Gradient | `#8fa6c2` → `#a49cbf` | `#5d7493` → `#74699a` |
| pi theme | `tau-fog-dark` | `tau-fog-light` |

<img src="themes/fog-dark.svg" alt="Fog, dark" width="49%"> <img src="themes/fog-light.svg" alt="Fog, light" width="49%">

### Sage

`/tau sage` · Muted greens and warm earth, like paper in daylight.

| | Dark | Light |
|---|---|---|
| Terminal background | `#1d211e` | `#f1f2ec` |
| Gradient | `#9fb59a` → `#b8b08d` | `#5b7a55` → `#7d7348` |
| pi theme | `tau-sage-dark` | `tau-sage-light` |

<img src="themes/sage-dark.svg" alt="Sage, dark" width="49%"> <img src="themes/sage-light.svg" alt="Sage, light" width="49%">

## High contrast

Readability first: every colour clears WCAG AAA (7:1) against its background.

### High Contrast

`/tau contrast` · Pure black or white with saturated colours that clear WCAG AAA for text.

| | Dark | Light |
|---|---|---|
| Terminal background | `#000000` | `#ffffff` |
| Gradient | `#00e5ff` → `#ffd600` | `#0039c6` → `#8a0094` |
| pi theme | `tau-contrast-dark` | `tau-contrast-light` |

<img src="themes/contrast-dark.svg" alt="High Contrast, dark" width="49%"> <img src="themes/contrast-light.svg" alt="High Contrast, light" width="49%">

## Removed looks

The `calm`, `bold` and `mono` looks are gone; a `tau.json` that still names
one falls back to nova with a warning. `mono` was the only colourless look:
on terminals without true colour Tau's palettes are approximated to 256
colours, and High Contrast is the most legible choice there.

## Add or change a theme

1. Edit `src/themes/catalogue.ts`: a theme is a dark and a light set of
   about a dozen colours (background, text, muted, dim, the two gradient
   colours and seven hues), plus optional code colours.
2. `npm run themes` writes the pi theme files to `themes/`.
3. `npm run theme-shots` draws the previews in `docs/themes/` (and
   `-- <name> --png <dir>` to look at PNGs; needs `rsvg-convert`).
4. `npm run theme-docs` rewrites this page.
5. `npm test` checks that the files are in sync, that pi loads every theme,
   and that text reads on its background.

Palette credits: Tokyo Night (enkia), Catppuccin, Dracula and Alucard,
Nord (Arctic Ice Studio), Gruvbox (morhetz), Rosé Pine, Kanagawa
(rebelot), Everforest (sainnhe), One Dark and One Light (Atom), Solarized
(Ethan Schoonover). All are published under the MIT licence.
