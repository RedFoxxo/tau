// Shared test and benchmark fixtures.
import type { Theme } from "@earendil-works/pi-coding-agent";
import { rgbColor, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { defaultConfig, type TauConfig } from "../src/core/config.ts";
import { Perf } from "../src/core/perf.ts";
import { TauFooter, type FooterData } from "../src/ui/footer.ts";
import { LiveState } from "../src/ui/state.ts";

export function fakeTheme(): Theme {
	const wrap = (t: string) => `\x1b[36m${t}\x1b[39m`;
	return {
		fg: (_c: string, t: string) => wrap(t),
		bg: (_c: string, t: string) => `\x1b[44m${t}\x1b[49m`,
		style: (t: string) => `\x1b[1;36;44m${t}\x1b[0m`,
		bold: (t: string) => `\x1b[1m${t}\x1b[22m`,
		getColorMode: () => "truecolor",
		getBgAnsi: () => "\x1b[48;2;30;30;40m",
		appearance: "dark",
		colors: new Proxy({}, { get: () => rgbColor(120, 160, 255) }),
	} as unknown as Theme;
}

export function liveState(): LiveState {
	const s = new LiveState();
	s.cwd = "/home/me/projects/tau";
	s.sessionName = "build footer";
	s.modelId = "claude-opus-5-5";
	s.modelProvider = "anthropic-team";
	s.compactionAt = 680_000;
	s.quietStartup = true;
	s.inventory = {
		context: ["~/.pi/agent/APPEND_SYSTEM.md", "~/.pi/agent/AGENTS.md"],
		skills: ["angular", "angular-developer", "browser", "council-mode", "desktop", "dotnet", "dotnet-webapi", "figma",
			"filter-syntax", "gitbutler", "leafwiki", "microsoft365", "migrate-dotnet8-to-dotnet9", "migrate-dotnet9-to-dotnet10",
			"optimizing-ef-core-queries", "pi-subagents", "platform-detection", "run-tests", "targetprocess"],
		prompts: ["/council", "/gather-context-and-clarify", "/parallel-cleanup", "/parallel-research", "/parallel-review", "/review-loop"],
		extensions: ["multiauth", "pi-background-tasks", "pi-guards", "pi-observational-memory", "pi-subagents", "pi-web-access",
			"rpiv-ask-user-question", "rpiv-todo", "tau", "timestamp-pi"],
	};
	s.thinking = "high";
	s.context = { percent: 42, tokens: 420_000, window: 1_000_000 };
	s.ledger.add({ input: 1_200, output: 3_400, cacheRead: 80_000, cacheWrite: 2_000, cost: { total: 1.23 } });
	s.cacheClock = { activeAt: 1_000_000 - 48_000, ttlMs: 5 * 60_000 };
	s.lastRun = { durationMs: 32_000, ttftMs: 1_200, outputTokens: 3_400, tps: 84.2, stalls: 1, stallMs: 1_500 };
	return s;
}

export function footerFor(
	state: LiveState,
	config: TauConfig = defaultConfig(),
	now = () => 0,
	statuses: Map<string, string> = new Map([["bg", "⏵ 2 tasks"]]),
	wallNow: () => number = () => 1_000_000,
) {
	const footerData: FooterData = { getGitBranch: () => "main", getExtensionStatuses: () => statuses };
	return new TauFooter(fakeTheme(), {
		state,
		config: () => config,
		footerData,
		measure: { width: visibleWidth, truncate: (p, w) => truncateToWidth(p, w) },
		perf: new Perf(),
		home: "/home/me",
		now,
		wallNow,
	});
}

