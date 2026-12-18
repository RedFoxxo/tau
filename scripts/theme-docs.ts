// Writes docs/themes.md from src/themes/catalogue.ts. Usage: npm run theme-docs
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { themeDocs } from "../src/themes/docs.ts";

writeFileSync(join(import.meta.dirname, "..", "docs", "themes.md"), themeDocs());
console.log("wrote docs/themes.md");
