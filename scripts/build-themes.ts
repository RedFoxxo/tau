// Writes the pi theme files Tau ships (themes/tau-<id>-<appearance>.json) from
// src/themes/catalogue.ts, and removes stale ones. Usage: npm run themes
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { THEMES } from "../src/themes/catalogue.ts";
import { piThemeFiles } from "../src/themes/derive.ts";

const dir = join(import.meta.dirname, "..", "themes");
mkdirSync(dir, { recursive: true });
const files = piThemeFiles(THEMES);
const keep = new Set(files.map((f) => f.file));
for (const name of readdirSync(dir)) if (name.startsWith("tau-") && name.endsWith(".json") && !keep.has(name)) rmSync(join(dir, name));
for (const { file, text } of files) writeFileSync(join(dir, file), text);
console.log(`wrote ${files.length} pi themes to themes/`);
