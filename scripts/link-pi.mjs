// Dev-only: symlink the host-provided pi packages from the local pi install into
// node_modules so tsc, tests and benchmarks resolve the exact versions pi runs.
// Nothing is downloaded. At runtime pi maps these imports to its own copies.
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const installDir = join(homedir(), ".pi", "agent", "install");
const version = readFileSync(join(installDir, "current-version"), "utf8").trim();
const piModules = join(installDir, "releases", version, "node_modules");

const links = [
	["@earendil-works/pi-coding-agent", "@earendil-works/pi-coding-agent"],
	["@earendil-works/pi-tui", "@earendil-works/pi-tui"],
	["@earendil-works/pi-ai", "@earendil-works/pi-ai"],
	["@earendil-works/pi-agent-core", "@earendil-works/pi-agent-core"],
	["@types/node", "@types/node"],
	["typebox", "typebox"],
];

for (const [name, target] of links) {
	const source = join(piModules, target);
	const dest = join("node_modules", name);
	if (!existsSync(source)) {
		console.warn(`skip ${name}: not found in pi ${version}`);
		continue;
	}
	mkdirSync(join(dest, ".."), { recursive: true });
	rmSync(dest, { force: true, recursive: true });
	symlinkSync(source, dest, "dir");
	console.log(`linked ${name} -> pi ${version}`);
}
