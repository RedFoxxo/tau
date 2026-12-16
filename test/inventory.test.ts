import assert from "node:assert/strict";
import { test } from "node:test";
import { buildInventory, flowRows, gridRows, packageName, splitLayout, pathName } from "../src/core/inventory.ts";

test("packageName strips registry, scope and version", () => {
	assert.equal(packageName("npm:pi-subagents@0.90.0"), "pi-subagents");
	assert.equal(packageName("npm:@juicesharp/rpiv-todo@2.16.0"), "rpiv-todo");
	assert.equal(packageName("git:github.com/user/repo@v1"), "repo");
	assert.equal(packageName("/home/me/tau"), "tau");
});

test("pathName finds a readable extension name", () => {
	assert.equal(pathName("/x/.mamami/marketplace/plugins/pi-guards/pi/extensions"), "pi-guards");
	assert.equal(pathName("/x/.pi/agent/mamami/rules.ts"), "rules");
	assert.equal(pathName("/x/tau/src/index.ts"), "tau");
	assert.equal(pathName("/x/tau/src/tau.ts"), "tau");
	assert.equal(pathName("/x/my-ext/index.ts"), "my-ext");
});

test("buildInventory groups commands, tools and settings", () => {
	const inv = buildInventory({
		commands: [
			{ name: "skill:figma", source: "skill" },
			{ name: "skill:angular", source: "skill" },
			{ name: "council", source: "prompt" },
			{ name: "bg", source: "extension", sourceInfo: { source: "npm:pi-background-tasks@2.6.10" } },
			{ name: "multiauth", source: "extension", sourceInfo: { source: "local", path: "/p/plugins/multiauth/pi/extensions/multiauth.ts" } },
			{ name: "help", source: "extension", sourceInfo: { source: "builtin" } },
			{ name: "tau", source: "extension", sourceInfo: { source: "cli", path: "/home/me/tau/src/tau.ts" } },
		],
		tools: [{ sourceInfo: { source: "npm:pi-web-access@0.48.0" } }, { sourceInfo: { source: "builtin" } }],
		settings: {
			packages: ["npm:pi-subagents@0.90.0", { source: "npm:pi-output-limits@0.1.1", extensions: [] }],
			extensions: ["/p/plugins/pi-guards/pi/extensions"],
		},
		contextFiles: ["~/.pi/agent/AGENTS.md"],
	});
	assert.deepEqual(inv.skills, ["angular", "figma"]);
	assert.deepEqual(inv.prompts, ["/council"]);
	assert.deepEqual(inv.extensions, ["multiauth", "pi-background-tasks", "pi-guards", "pi-subagents", "pi-web-access", "tau"]);
	assert.deepEqual(inv.context, ["~/.pi/agent/AGENTS.md"]);
});

test("gridRows sizes each column to its own longest item", () => {
	const { rows, widths } = gridRows(["a", "bb", "c", "d", "e"], 10, 2);
	assert.deepEqual(rows, [["a", "c", "e"], ["bb", "d"]]);
	assert.deepEqual(widths, [2, 1, 1]);
	// One long item only widens its own column.
	const mixed = gridRows(["a", "b", "c", "a-very-long-name"], 22, 2);
	assert.deepEqual(mixed.widths, [1, 16]);
	assert.deepEqual(gridRows([], 10).rows, []);
	assert.equal(gridRows(["one", "two"], 3).rows.length, 2);
});

test("splitLayout balances a big main card against the side stack", () => {
	// Main card height shrinks as it widens; side cards grow as they narrow.
	const heightAt = (card: number, width: number) => (card === 0 ? Math.ceil(400 / width) : Math.ceil(120 / width) + 2);
	const best = splitLayout(3, 100, 1, 20, heightAt);
	assert.ok(best);
	assert.equal(best.mainWidth + best.sideWidth + 1, 100);
	for (let w = 20; w <= 79; w++) {
		const h = Math.max(heightAt(0, w), heightAt(1, 99 - w) + heightAt(2, 99 - w));
		assert.ok(best.height <= h);
	}
	assert.equal(splitLayout(1, 100, 1, 20, heightAt), undefined);
	assert.equal(splitLayout(3, 30, 1, 20, heightAt), undefined);
});

test("flowRows wraps at the width and keeps long items whole", () => {
	assert.deepEqual(flowRows(["ab", "cd", "ef"], 7), [["ab", "cd"], ["ef"]]);
	assert.deepEqual(flowRows(["a-very-long-item", "b"], 5), [["a-very-long-item"], ["b"]]);
	assert.deepEqual(flowRows([], 10), []);
});
