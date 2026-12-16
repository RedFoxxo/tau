import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { MEMORY_ENTRY_TYPES, memoryEvent } from "../src/integrations/memory.ts";
import { getKit } from "../src/ui/design.ts";
import { memoryLines } from "../src/ui/memory.ts";
import { fakeTheme } from "./fixtures.ts";

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const obs = (content: string, relevance = "medium") => ({
	id: "a1b2c3d4e5f6",
	content,
	timestamp: "2026-12-16T12:00:00Z",
	relevance,
	sourceEntryIds: ["e1"],
	tokenCount: 12,
});

test("the three entry types pi-observational-memory saves", () => {
	assert.deepEqual([...MEMORY_ENTRY_TYPES], ["om.observations.recorded", "om.reflections.recorded", "om.observations.dropped"]);
});

test("observations: a count, and each observation with its importance", () => {
	const event = memoryEvent("om.observations.recorded", {
		observations: [obs("User prefers Hyprland Lua config", "high"), obs("MailCraft runs in the cachyos distrobox")],
		coversUpToId: "e9",
	});
	assert.deepEqual(event, {
		headline: "2 observations saved",
		items: [
			{ text: "User prefers Hyprland Lua config", important: true },
			{ text: "MailCraft runs in the cachyos distrobox", important: false },
		],
	});
	assert.equal(memoryEvent("om.observations.recorded", { observations: [obs("one", "critical")], coversUpToId: "e" })?.headline, "1 observation saved");
});

test("reflections and dropped observations", () => {
	const reflection = { id: "f6e5d4c3b2a1", content: "Prefers small focused changes", supportingObservationIds: ["a1b2c3d4e5f6"], tokenCount: 6 };
	assert.deepEqual(memoryEvent("om.reflections.recorded", { reflections: [reflection], coversUpToId: "e" }), {
		headline: "1 reflection saved",
		items: [{ text: "Prefers small focused changes", important: false }],
	});
	assert.deepEqual(memoryEvent("om.observations.dropped", { observationIds: ["a", "b", "c"], coversUpToId: "e" }), {
		headline: "3 old observations dropped",
		items: [],
	});
});

test("anything else is not a memory event", () => {
	assert.equal(memoryEvent("om.folded", {}), undefined);
	assert.equal(memoryEvent("om.observations.recorded", { observations: [] }), undefined);
	assert.equal(memoryEvent("om.observations.recorded", undefined), undefined);
	assert.equal(memoryEvent("om.observations.dropped", { observationIds: "a" }), undefined);
});

test("collapsed: one quiet line; expanded: every item, cut to the width", () => {
	const kit = getKit(fakeTheme(), "nova", "nerd");
	const event = { headline: "2 observations saved", items: [{ text: "First thing", important: true }, { text: "x".repeat(200), important: false }] };
	const collapsed = memoryLines(kit, event, false, 80).map(plain);
	assert.equal(collapsed.length, 1);
	assert.match(collapsed[0]!, new RegExp(`^ ${kit.icons.memory}${kit.gap(kit.icons.memory)}memory · 2 observations saved$`));
	const expanded = memoryLines(kit, event, true, 80).map(plain);
	assert.equal(expanded[0], collapsed[0]);
	assert.ok(expanded.some((l) => l.includes("First thing")));
	assert.ok(expanded.length > 3, "long items wrap instead of being cut off");
	for (const line of expanded) assert.ok(visibleWidth(line) <= 80, `fits: ${line}`);
});

test("nothing to expand: the line stays the same", () => {
	const kit = getKit(fakeTheme(), "nova", "nerd");
	const event = { headline: "3 old observations dropped", items: [] };
	assert.deepEqual(memoryLines(kit, event, true, 80), memoryLines(kit, event, false, 80));
});
