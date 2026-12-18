// τ tau: a fast, cohesive terminal workspace for pi.
//
// Event handlers only update a small snapshot (LiveState) and bump its version.
// Components compare versions and return cached lines when nothing changed.
// The per-token hot path (message_update) records a timestamp and nothing else.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { CompactionSummaryMessageComponent, estimateTokens, ExtensionRunner, getAgentDir, getMarkdownTheme, highlightCode, keyText, SettingsManager, VERSION, type ExtensionAPI, type ExtensionContext, type Theme } from "@earendil-works/pi-coding-agent";
import { Markdown, MouseRegion, Spacer, truncateToWidth, visibleWidth, type TUI } from "@earendil-works/pi-tui";
import { applySetting, defaultConfig, loadConfig, nextDockSize, saveConfig, type TauConfig } from "./core/config.ts";
import { type CacheClock, cacheState, nextCacheClock } from "./core/cache.ts";
import { extraUsage } from "./core/ledger.ts";
import { compactionPoint, memoryEstimate } from "./core/context.ts";
import { compactionLine } from "./ui/compaction.ts";
import { buildInventory } from "./core/inventory.ts";
import type { Measure } from "./core/layout.ts";
import { Perf } from "./core/perf.ts";
import { RunTracker } from "./core/telemetry.ts";
import { forgetKits, getKit, type Kit, type ThinkingLevel } from "./ui/design.ts";
import { THEME_IDS } from "./themes/catalogue.ts";
import { piThemeName, piThemeSetting, themeOfPiSetting } from "./themes/derive.ts";
import { BgTasksClient, isService } from "./integrations/bgtasks.ts";
import { fromAnthropicUsage, LimitsRouter, mergeLimits, USAGE_HEADERS, USAGE_POLL_MS, USAGE_URL, usageCacheEntry, usageDue, withUsageCacheEntry, type Limits, type UsageCacheEntry } from "./integrations/limits.ts";
import { MEMORY_ENTRY_TYPES, memoryEvent, type MemoryEvent } from "./integrations/memory.ts";
import { Fleet, isLive } from "./integrations/fleet.ts";
import { SubagentsClient } from "./integrations/subagents.ts";
import { replayTodos, TODO_TOOL, todosFromDetails, todoView, type Todo } from "./integrations/todos.ts";
import { FINISHED_VISIBLE_MS, TauDock, TODOS_DONE_VISIBLE_MS } from "./ui/dock.ts";
import { TauEditor } from "./ui/editor.ts";
import { TauFooter, WAIT_TICK_MS } from "./ui/footer.ts";
import { EmptyHeader, TauHeader } from "./ui/header.ts";
import { styleMarkdown, userHeader, type MarkdownStyle } from "./ui/markdown.ts";
import { compactToolRenderer, ToolGroups } from "./ui/tools.ts";
import { installNoticeHook, noticeView, NoticeRow, type NoticeHook } from "./ui/notices.ts";
import { clockTime, TURN_END_ENTRY, TURN_ENTRY, turnDurations, TurnHeaderComponent, type TurnData } from "./ui/turns.ts";
import { openKeys } from "./ui/keys.ts";
import { openInspector } from "./ui/inspector.ts";
import { openSettings } from "./ui/settings.ts";
import { LiveState } from "./ui/state.ts";

const TICK_MS = 1_000;
/** pi-subagents' tool: Tau reads its calls for the fleet (tasks, foreground progress). */
const SUBAGENT_TOOL = "subagent";

const measure: Measure = {
	width: visibleWidth,
	truncate: (plain, width) => truncateToWidth(plain, width, "…"),
};

type AssistantLike = {
	role: string;
	timestamp?: number;
	usage?: { input: number; output: number; cacheRead: number; cacheWrite: number; cacheWrite1h?: number; cost: { total: number } };
};

/** PI_CACHE_RETENTION=long asks providers for 1-hour prompt caching. */
const longRetention = () => process.env.PI_CACHE_RETENTION === "long";

export default function tau(pi: ExtensionAPI) {
	const configPath = join(getAgentDir(), "tau.json");
	const perf = new Perf();
	const tracker = new RunTracker();
	const state = new LiveState();
	const home = homedir();

	let config: TauConfig = defaultConfig();
	let installed = false;
	/** True in the interactive terminal only; print, RPC and subagent runs get none of Tau's side effects. */
	let tuiMode = false;
	/** Set at session_shutdown: the session's ctx objects are stale after it, so nothing touches them. */
	let disposed = false;
	let ticker: ReturnType<typeof setInterval> | undefined;
	let footerTui: TUI | undefined;
	let unsubscribeFooter: (() => void) | undefined;
	/** pi-background-tasks, through its host interface; undefined until a session starts. */
	let bgTasks: BgTasksClient | undefined;
	/** pi-subagents, through its event-bus RPC; undefined until a session starts. */
	let subagents: SubagentsClient | undefined;
	/** Every subagent of this session, for the dock and the inspector (Alt+A). */
	let fleet: Fleet | undefined;
	/** Reads live workers' session files once a second, while any run. */
	let fleetTimer: ReturnType<typeof setInterval> | undefined;
	/** pi's footer data (git branch, other extensions' statuses), captured for the dock. */
	let footerDataRef: { getExtensionStatuses(): ReadonlyMap<string, string> } | undefined;

	const getConfig = () => config;
	let themeOf: (() => Theme) | undefined;
	const isTui = (ctx: ExtensionContext) => ctx.hasUI && ctx.mode === "tui";

	// ---- snapshots ---------------------------------------------------------

	/** True when a command or tool comes from pi-observational-memory, so its compaction trigger applies. */
	let memoryLoadedCache: boolean | undefined;
	const memoryLoaded = () => {
		memoryLoadedCache ??= [...pi.getCommands(), ...pi.getAllTools()].some((item) => item.sourceInfo?.source?.includes("observational-memory"));
		return memoryLoadedCache;
	};

	const snapshotModel = (ctx: ExtensionContext) => {
		state.modelId = ctx.model?.id;
		state.modelProvider = ctx.model?.provider;
		state.thinking = pi.getThinkingLevel() as ThinkingLevel;
		updateCompactionPoint(ctx);
	};

	/** Real context minus the memory estimate at the session's first known size: system prompt, tools. */
	let contextOverhead: number | undefined;
	/** Per message, pi's token estimate (messages never change, so it is computed once). */
	const estimates = new WeakMap<object, number>();
	const estimateOnce = (message: unknown) => {
		if (!message || typeof message !== "object") return 0;
		let tokens = estimates.get(message);
		if (tokens === undefined) {
			tokens = estimateTokens(message as Parameters<typeof estimateTokens>[0]);
			estimates.set(message, tokens);
		}
		return tokens;
	};

	/**
	 * Where compaction really happens: pi's point, or pi-observational-memory's threshold
	 * converted from its own estimate of the conversation to pi's real count.
	 */
	const updateCompactionPoint = (ctx: ExtensionContext) => {
		const loaded = memoryLoaded();
		const estimate = loaded ? memoryEstimate(ctx.sessionManager.getBranch(), estimateOnce) : undefined;
		const real = state.context?.tokens ?? null;
		// The fixed part is measured once per session, at the first answer with a known size.
		if (contextOverhead === undefined && real && estimate !== undefined) contextOverhead = Math.max(0, real - estimate);
		state.compactionAt = compactionPoint({
			window: ctx.model?.contextWindow ?? 0,
			provider: ctx.model?.provider,
			modelId: ctx.model?.id,
			settings: pi.getSettings(),
			memoryLoaded: loaded,
			realTokens: real,
			...(estimate !== undefined ? { memoryEstimate: estimate } : {}),
			...(contextOverhead !== undefined ? { overhead: contextOverhead } : {}),
		})?.tokens;
	};

	const snapshotContext = (ctx: ExtensionContext) => {
		const usage = ctx.getContextUsage();
		if (usage) {
			state.context = { percent: usage.percent, tokens: usage.tokens, window: usage.contextWindow };
			updateCompactionPoint(ctx);
			return;
		}
		// No estimate yet: a fresh session is empty; otherwise the size is unknown until the next reply.
		const window = ctx.model?.contextWindow ?? 0;
		const empty = !ctx.sessionManager.getBranch().some((e) => e.type === "message");
		state.context = window > 0 ? { percent: empty ? 0 : null, tokens: empty ? 0 : null, window } : undefined;
	};

	const snapshotInventory = (ctx: ExtensionContext) => {
		const settings = pi.getSettings() as unknown as Record<string, unknown>;
		state.quietStartup = settings.quietStartup === "header";
		state.inventory = buildInventory({
			commands: pi.getCommands(),
			tools: pi.getAllTools(),
			settings,
			contextFiles: contextFiles(ctx, home),
		});
	};

	/** Re-reads totals and the cache clock from the branch (session start, switch, tree navigation). */
	const rebuildLedger = (ctx: ExtensionContext) => {
		state.ledger.reset();
		let clock: CacheClock | undefined;
		// Totals cover the whole session file, like pi's own footer; the cache clock follows the branch.
		for (const entry of ctx.sessionManager.getEntries()) {
			if (entry.type === "message" && entry.message.role === "assistant") state.ledger.add((entry.message as AssistantLike).usage);
		}
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type === "message" && entry.message.role === "assistant") {
				const message = entry.message as AssistantLike;
				clock = nextCacheClock(clock, message.usage, message.timestamp ?? Date.now(), longRetention());
			}
		}
		state.cacheClock = clock;
		syncExtraUsage(ctx);
	};

	/** What pi's footer counts besides assistant messages: usage entries, tool results with usage, summaries. */
	const syncExtraUsage = (ctx: ExtensionContext) => {
		state.ledger.setExtra(extraUsage(ctx.sessionManager.getEntries()));
	};

	/** rpiv-todo's list as saved on the branch (session start, switch, tree navigation). */
	const snapshotTodos = (ctx: ExtensionContext) => {
		state.todos = replayTodos(ctx.sessionManager.getBranch());
		// A list that was already done in the saved session finished long ago: don't show it again.
		state.todosDoneAt = allDone(state.todos) ? 0 : undefined;
		redrawWhenDoneExpires(state.todos);
	};

	const allDone = (todos: readonly Todo[] | undefined): boolean => {
		const view = todos ? todoView(todos) : undefined;
		return view !== undefined && view.done === view.total;
	};

	/** The dock hides a finished list after a minute; redraw then, even if nothing else does. */
	let doneTimer: ReturnType<typeof setTimeout> | undefined;
	const redrawWhenDoneExpires = (todos: readonly Todo[] | undefined) => {
		if (doneTimer) clearTimeout(doneTimer);
		doneTimer = undefined;
		if (!allDone(todos) || !state.todosDoneAt) return;
		const left = state.todosDoneAt + TODOS_DONE_VISIBLE_MS - Date.now();
		if (left <= 0) return;
		doneTimer = setTimeout(() => {
			doneTimer = undefined;
			if (disposed) return;
			state.bump();
		}, left + 100);
		doneTimer.unref?.();
	};

	/** Finished background jobs leave the dock after a minute; redraw then, even if nothing else does. */
	let tasksTimer: ReturnType<typeof setTimeout> | undefined;
	const redrawWhenTasksExpire = () => {
		if (tasksTimer) clearTimeout(tasksTimer);
		tasksTimer = undefined;
		const now = Date.now();
		const ends = (bgTasks?.tasks ?? []).flatMap((t) => (t.status !== "running" && t.endTime !== undefined && now - t.endTime < FINISHED_VISIBLE_MS ? [t.endTime + FINISHED_VISIBLE_MS] : []));
		if (ends.length === 0) return;
		tasksTimer = setTimeout(() => {
			tasksTimer = undefined;
			if (disposed) return;
			state.bump();
			redrawWhenTasksExpire();
		}, Math.min(...ends) - now + 100);
		tasksTimer.unref?.();
	};

	const snapshotAll = (ctx: ExtensionContext) => {
		state.cwd = ctx.cwd;
		state.sessionName = pi.getSessionName();
		snapshotModel(ctx);
		snapshotContext(ctx);
		snapshotInventory(ctx);
		snapshotTodos(ctx);
		rebuildLedger(ctx);
		state.bump();
	};

	// ---- install / uninstall ----------------------------------------------

	const applyWorkingIndicator = (ctx: ExtensionContext) => {
		const kit = getKit(ctx.ui.theme, config.preset, config.icons);
		ctx.ui.setWorkingIndicator({ frames: [...kit.spinner.frames], intervalMs: kit.spinner.intervalMs });
		// Tau's status line (ready / working) replaces pi's separate working row.
		ctx.ui.setWorkingVisible(!config.footer.timer || config.editor.spinnerInBorder);
	};

	const applyHeader = (ctx: ExtensionContext) => {
		if (config.header === "pi") ctx.ui.setHeader(undefined);
		else if (config.header === "none") ctx.ui.setHeader(() => new EmptyHeader());
		else ctx.ui.setHeader((_tui, theme) => new TauHeader(theme, getConfig, measure, VERSION, state));
	};

	const install = (ctx: ExtensionContext) => {
		if (!isTui(ctx) || installed) return;
		installed = true;
		themeOf = () => ctx.ui.theme;
		applyHeader(ctx);
		ctx.ui.setFooter((tui, theme, footerData) => {
			footerTui = tui;
			footerDataRef = footerData;
			unsubscribeFooter?.();
			const unsubState = state.subscribe(() => tui.requestRender());
			const unsubBranch = footerData.onBranchChange(() => tui.requestRender());
			unsubscribeFooter = () => {
				unsubState();
				unsubBranch();
			};
			const footer = new TauFooter(theme, {
				state,
				config: getConfig,
				footerData,
				measure,
				perf,
				home,
				now: () => performance.now(),
				wallNow: () => Date.now(),
			});
			return {
				render: (width: number) => footer.render(width),
				invalidate: () => {
					forgetKits();
					footer.invalidate();
				},
				dispose: () => {
					unsubscribeFooter?.();
					unsubscribeFooter = undefined;
					footerTui = undefined;
				},
			};
		});
		ctx.ui.setWidget(
			"tau-dock",
			(_tui, theme) =>
				new TauDock(theme, {
					config: getConfig,
					statuses: () => footerDataRef?.getExtensionStatuses(),
					tasks: () => (bgTasks?.connected ? bgTasks.tasks : undefined),
					todos: () => state.todos,
					todosDoneAt: () => state.todosDoneAt,
					agents: () => dockAgents(),
					now: () => Date.now(),
				}),
			{ placement: "aboveEditor" },
		);
		// Another extension's editor (vim modes, ...) stays: Tau's own, from before a /reload, is replaced.
		const existing = ctx.ui.getEditorComponent() as ((...args: never[]) => unknown) | undefined;
		if (existing && !(existing as { tau?: boolean }).tau) {
			ctx.ui.notify("tau: another extension set its own editor, so Tau keeps it (the border, labels and context bar are off).", "warning");
		} else {
			const factory: Parameters<typeof ctx.ui.setEditorComponent>[0] = (tui, editorTheme, keybindings) =>
				new TauEditor(tui, editorTheme, keybindings, {
					config: getConfig,
					kit: () => getKit(ctx.ui.theme, config.preset, config.icons),
					thinking: () => state.thinking,
					model: () => (state.modelId ? { provider: state.modelProvider, id: state.modelId } : undefined),
					context: () => state.context,
					compactionAt: () => state.compactionAt,
					isWorking: () => state.runStartedAt !== null,
					armEscape: (until) => {
						state.escArmedUntil = until;
						state.bump();
					},
					escapeArmedUntil: () => state.escArmedUntil,
				});
			(factory as unknown as { tau: boolean }).tau = true;
			ctx.ui.setEditorComponent(factory);
		}
		applyWorkingIndicator(ctx);
	};

	const uninstall = (ctx: ExtensionContext) => {
		if (!installed) return;
		installed = false;
		ctx.ui.setHeader(undefined);
		ctx.ui.setFooter(undefined);
		ctx.ui.setWidget("tau-dock", undefined);
		footerDataRef = undefined;
		if ((ctx.ui.getEditorComponent() as { tau?: boolean } | undefined)?.tau) ctx.ui.setEditorComponent(undefined);
		ctx.ui.setWorkingIndicator();
		ctx.ui.setWorkingVisible(true);
		unsubscribeFooter?.();
		unsubscribeFooter = undefined;
	};

	/**
	 * Sets pi's theme to the chosen theme's light/dark pair. The pair is saved in pi's settings, so pi
	 * follows the terminal's appearance from its next start; now, the half that matches the current
	 * appearance is applied without saving over the pair. The current appearance is the active pi
	 * theme's, which is the terminal's unless a fixed theme was picked against it.
	 * pi's own /settings shows the new theme after /reload (its copy of the settings is pi's).
	 */
	const applyPiTheme = async (id: string, ctx: ExtensionContext): Promise<void> => {
		const appearance = ctx.ui.theme.appearance === "light" ? "light" : "dark";
		const live = ctx.ui.getTheme(piThemeName(id, appearance));
		if (!live) {
			ctx.ui.notify("tau: pi has not loaded Tau's themes yet; run /reload, then pick the theme again", "warning");
			return;
		}
		try {
			const settings = SettingsManager.create(ctx.cwd, getAgentDir());
			const before = settings.getThemeSetting();
			settings.drainErrors(); // reading a broken project file is not this write's failure
			settings.setTheme(piThemeSetting(id));
			await settings.flush();
			const failed = settings.drainErrors().find((e) => e.scope === "global");
			if (failed) throw failed.error;
			// The first time Tau replaces a theme of the user's own, say what it was, so it can be restored.
			if (before && !themeOfPiSetting(before)) ctx.ui.notify(`tau: pi's theme was "${before}"; pick it again in /settings to keep it, and turn off "Theme: pi's colours too" in /tau`, "info");
		} catch (error) {
			ctx.ui.notify(`tau: could not save pi's theme: ${(error as Error).message}`, "error");
		}
		if (disposed) return;
		ctx.ui.setTheme(live);
	};

	const applyConfig = (next: TauConfig, ctx: ExtensionContext) => {
		const prev = config;
		config = next;
		// pi caches rendered Markdown per text; redraw so thinking shows or hides at once.
		if (prev.showThinking !== next.showThinking) {
			footerTui?.invalidate();
			footerTui?.requestRender(true);
		}
		try {
			saveConfig(configPath, next);
		} catch (error) {
			ctx.ui.notify(`tau: could not save settings: ${(error as Error).message}`, "error");
		}
		if (next.enabled && next.piTheme && (prev.preset !== next.preset || !prev.piTheme)) void applyPiTheme(next.preset, ctx);
		if (!next.enabled) {
			uninstall(ctx);
			return;
		}
		if (!installed) {
			install(ctx);
			return;
		}
		if (prev.header !== next.header) applyHeader(ctx);
		applyWorkingIndicator(ctx);
		state.bump();
		syncTicker();
	};

	// ---- tick: spinner speed while busy, 1 Hz for the cache countdown, else none ----

	const busy = () => state.runStartedAt !== null || state.compactingSince !== null;
	const tickInterval = (): number | undefined => {
		if (busy()) return config.footer.timer && themeOf ? getKit(themeOf(), config.preset, config.icons).spinner.intervalMs : TICK_MS;
		// Running jobs and agents show their elapsed time; the waiting dot breathes faster than that.
		if (state.recap.jobs > 0 || state.recap.agents > 0) return config.footer.timer ? WAIT_TICK_MS : TICK_MS;
		if (config.footer.cacheTimer && cacheState(state.cacheClock, Date.now())?.kind === "warm") return TICK_MS;
		return undefined;
	};
	let tickEvery: number | undefined;

	const syncTicker = () => {
		const every = tickInterval();
		if (every === tickEvery && (ticker || every === undefined)) return;
		stopTicker();
		tickEvery = every;
		if (every === undefined) return;
		ticker = setInterval(() => {
			footerTui?.requestRender();
			// Re-plans itself when a run ends or the countdown has shown "expired".
			if (tickInterval() !== tickEvery) syncTicker();
		}, every);
		ticker.unref?.();
	};

	const stopTicker = () => {
		if (ticker) clearInterval(ticker);
		ticker = undefined;
		tickEvery = undefined;
	};

	const warnAboutConflicts = (ctx: ExtensionContext) => {
		const rivals = pi.getCommands().filter((c) => c.name === "pi-beautiful-tui" || c.name === "beautiful-tui");
		if (rivals.length > 0) {
			ctx.ui.notify(
				"tau: pi-beautiful-tui is also loaded. Both replace the header, footer and editor, and the last one wins. Disable one of them.",
				"warning",
			);
		}
	};

	// ---- events ------------------------------------------------------------

	/** Which tool calls sit side by side, from the saved branch (session start, tree navigation). */
	const rebuildGroups = (ctx: ExtensionContext) => {
		turnTimes = turnDurations(ctx.sessionManager.getEntries());
		toolGroups.clear();
		for (const entry of ctx.sessionManager.getBranch()) {
			const e = entry as { type?: string; customType?: string; message?: { role?: string; content?: Array<{ type?: string; id?: string }> } };
			if (e.type === "message" && e.message?.role === "assistant") toolGroups.addMessage(e.message.content);
			else if (e.type === "message" && e.message?.role === "toolResult") continue;
			// Only what is drawn between rows ends a group: other messages and Tau's answer headers
			// (memory steps are hidden, so they don't).
			else if (e.type === "message" || (e.type === "custom" && e.customType === TURN_ENTRY)) toolGroups.breakRun();
		}
	};

	pi.on("session_start", (_event, ctx) => {
		disposed = false;
		tuiMode = isTui(ctx);
		memoryLoadedCache = undefined;
		contextOverhead = undefined;
		if (tuiMode) startUsagePolling(ctx);
		rebuildGroups(ctx);
		turnAt = undefined;
		const loaded = loadConfig(configPath);
		config = loaded.config;
		for (const warning of loaded.warnings) ctx.ui.notify(`tau: ${warning}`, "warning");
		state.lastRun = undefined;
		state.runStartedAt = null;
		snapshotAll(ctx);
		if (config.enabled) {
			install(ctx);
			if (isTui(ctx)) warnAboutConflicts(ctx);
		}
		if (isTui(ctx) && !subagents) {
			subagents = new SubagentsClient(pi.events, () => {
				state.recap = { ...state.recap, agents: subagents?.totalActive ?? 0 };
				state.bump();
				syncTicker();
			});
			const client = subagents;
			fleet = new Fleet({
				call: (method, params) => client.call(method, params),
				onChange: () => {
					syncFleetTimer();
					state.bump();
				},
				now: () => Date.now(),
				parentSessionFile: () => (disposed ? undefined : ctx.sessionManager.getSessionFile()),
				contextWindow: (provider, model) => (disposed ? undefined : ctx.modelRegistry.find(provider, model)?.contextWindow),
			});
			const f = fleet;
			client.onStatus = (data) => f.status(data);
			client.onEvent = (name) => f.event(name);
			subagents.start();
		}
		if (isTui(ctx) && !bgTasks) {
			bgTasks = new BgTasksClient(pi.events, () => {
				const running = (bgTasks?.tasks ?? []).filter((t) => t.status === "running");
				const services = running.filter(isService).length;
				state.recap = { ...state.recap, services, jobs: running.length - services };
				state.bump();
				redrawWhenTasksExpire();
				syncTicker();
			});
			bgTasks.start();
		}
		syncTicker();
	});

	// ---- pi's compaction block ----------------------------------------------
	// pi draws it itself and has no renderer hook, so the class's drawing is
	// swapped once per process (it survives /reload); each loaded Tau sets the
	// hook it calls. Without Tau (off, or unloaded) pi's own drawing returns.
	type CompactionBlock = {
		expanded: boolean;
		message: { tokensBefore: number; summary: string; timestamp?: number | string };
		markdownTheme: unknown;
		timestamp?: number;
		paddingX: number;
		paddingY: number;
		bgFn?: (text: string) => string;
		tauBg?: ((text: string) => string) | null;
		clear(): void;
		addChild(child: unknown): void;
		setBgFn(fn?: (text: string) => string): void;
		setExpanded(expanded: boolean): void;
	};
	const styleCompaction = (block: CompactionBlock): boolean => {
		if (!config.enabled || !themeOf || typeof block.message?.tokensBefore !== "number") return false;
		const theme = themeOf();
		const kit = () => getKit(theme, config.preset, config.icons);
		block.setBgFn(undefined);
		block.paddingX = 0;
		block.paddingY = 0;
		// pi passes no timestamp when it rebuilds a session; the compaction message carries its own.
		const stamp = block.timestamp ?? block.message.timestamp;
		const at = typeof stamp === "number" ? stamp : typeof stamp === "string" ? Date.parse(stamp) : Number.NaN;
		const info = { tokensBefore: block.message.tokensBefore, ...(Number.isFinite(at) ? { at } : {}) };
		const expanded = block.expanded;
		const line = { render: (width: number) => [compactionLine(kit(), info, width, expanded, keyText("app.tools.expand"))], invalidate() {} };
		block.clear();
		if (!expanded) {
			block.addChild(new MouseRegion(line, (event) => (event.type === "click" && event.button === "left" ? (block.setExpanded(true), { handled: true }) : undefined)));
			return true;
		}
		block.addChild(new MouseRegion(line, (event) => (event.type === "click" && event.button === "left" ? (block.setExpanded(false), { handled: true }) : undefined)));
		block.addChild(new Spacer(1));
		block.addChild(
			new Markdown(block.message.summary, 4, 0, block.markdownTheme as ConstructorParameters<typeof Markdown>[3], {
				color: (text: string) => theme.fg("muted", text),
			}),
		);
		return true;
	};
	// ---- subagents: the fleet behind the dock rows and the inspector ----

	/** The dock's running agents: Tau's fleet when it knows them, else pi-subagents' own list. */
	const dockAgents = () => {
		const live = fleet?.workers().filter(isLive) ?? [];
		if (live.length === 0) return subagents?.agents.map((a) => ({ ...a, agent: a.role ?? a.agent, task: a.goal }));
		return live.map((w) => ({
			key: w.key,
			agent: w.agent,
			task: w.task,
			model: w.model?.replace(/^claude-/, ""),
			startedAt: w.startedAt,
			tokens: w.input !== undefined || w.output !== undefined ? (w.input ?? 0) + (w.output ?? 0) : undefined,
			now: w.now,
			state: w.state === "queued" || w.state === "paused" ? w.state : ("running" as const),
		}));
	};

	const syncFleetTimer = () => {
		const want = fleet?.workers().some(isLive) ?? false;
		if (want && !fleetTimer) {
			fleetTimer = setInterval(() => fleet?.pollLogs(), 1_000);
			fleetTimer.unref?.();
		} else if (!want && fleetTimer) {
			clearInterval(fleetTimer);
			fleetTimer = undefined;
		}
	};

	// The main agent's subagent calls: each worker's task, and foreground progress.
	pi.on("tool_execution_start", (event) => {
		if (event.toolName === SUBAGENT_TOOL) fleet?.toolStart(event.toolCallId, event.args);
	});
	pi.on("tool_execution_update", (event) => {
		if (event.toolName === SUBAGENT_TOOL) fleet?.toolUpdate(event.toolCallId, event.partialResult);
	});
	pi.on("tool_execution_end", (event) => {
		if (event.toolName === SUBAGENT_TOOL) fleet?.toolEnd(event.toolCallId, event.result, event.isError);
	});

	const compactionHook = installCompactionHook();
	compactionHook.current = styleCompaction;

	// pi-subagents' notices as Tau rows (ui/notices.ts); its own block while Tau is off.
	const styleNotice: NoticeHook["current"] = (component, source, options, theme) => {
		if (!config.enabled) return undefined;
		const view = noticeView(component);
		if (!view) return undefined;
		return new NoticeRow(view, () => getKit(theme, config.preset, config.icons), options.expanded, source, getMarkdownTheme(), keyText("app.tools.expand") || "click");
	};
	const noticeHook = installNoticeHook((ExtensionRunner as unknown as { prototype?: Record<string | symbol, unknown> } | undefined)?.prototype);
	noticeHook.current = styleNotice;

	pi.on("session_shutdown", () => {
		disposed = true;
		if (compactionHook.current === styleCompaction) compactionHook.current = undefined;
		if (noticeHook.current === styleNotice) noticeHook.current = undefined;
		stopUsagePolling();
		stopTicker();
		stopStreamListener();
		if (doneTimer) clearTimeout(doneTimer);
		doneTimer = undefined;
		if (tasksTimer) clearTimeout(tasksTimer);
		tasksTimer = undefined;
		bgTasks?.dispose();
		bgTasks = undefined;
		subagents?.dispose();
		subagents = undefined;
		fleet?.dispose();
		fleet = undefined;
		syncFleetTimer();
		unsubscribeFooter?.();
		unsubscribeFooter = undefined;
		installed = false;
	});

	pi.on("agent_start", () => {
		if (!tuiMode) return;
		// The header is saved with the run's first assistant message, so it sits below the user's message.
		turnAt = config.enabled ? Date.now() : undefined;
		turnHeaderSaved = false;
		const now = performance.now();
		if (config.footer.lastRun) tracker.start(now); // hidden segment: no per-chunk bookkeeping
		state.runStartedAt = now;
		syncTicker();
		state.bump();
	});

	pi.on("message_start", (event) => {
		if (!tuiMode) return;
		const started = event.message as { role?: string; content?: unknown; timestamp?: number };
		if (started.role === "user") noteUserMessage(started);
		if (turnAt === undefined || turnHeaderSaved || started.role !== "assistant") return;
		turnHeaderSaved = true;
		pi.appendEntry(TURN_ENTRY, { at: turnAt, model: state.modelId, provider: state.modelProvider } satisfies TurnData);
	});

	// Hot path: once per streamed chunk. Record a timestamp, nothing more.
	pi.on("message_update", (event) => {
		const e = event.assistantMessageEvent;
		if (config.footer.lastRun && (e.type === "text_delta" || e.type === "thinking_delta" || e.type === "toolcall_delta") && e.delta.length > 0) {
			tracker.delta(performance.now());
		}
		// Tool rows join their group while the message streams, not only when it ends.
		if (e.type === "toolcall_start" || e.type === "toolcall_end" || e.type === "text_start" || e.type === "thinking_start") {
			const m = event.message as { role?: string; timestamp?: number; content?: Array<{ type?: string; id?: string }> };
			if (m.role === "assistant") toolGroups.addMessage(m.content, { key: String(m.timestamp ?? "live") });
		}
	});

	pi.on("message_end", (event, ctx) => {
		const message = event.message as AssistantLike;
		if (message.role !== "assistant") {
			if (message.role !== "toolResult") toolGroups.breakRun(); // the user's message or a notice sits between
			else if ((event.message as { usage?: unknown }).usage) syncExtraUsage(ctx); // a subagent's or codemode's own spend
			return;
		}
		const finished = event.message as { timestamp?: number; content?: Array<{ type?: string; id?: string }> };
		toolGroups.addMessage(finished.content, { key: String(finished.timestamp ?? "live"), final: true });
		if (config.footer.lastRun) tracker.messageEnd(performance.now(), message.usage?.output ?? 0);
		state.ledger.add(message.usage);
		state.cacheClock = nextCacheClock(state.cacheClock, message.usage, Date.now(), longRetention());
		snapshotContext(ctx);
		state.bump();
	});

	// Every todo call (also ones made from codemode) returns the whole list.
	pi.on("tool_execution_end", (event) => {
		if (event.toolName !== TODO_TOOL || event.isError) return;
		const todos = todosFromDetails((event.result as { details?: unknown } | undefined)?.details);
		if (!todos) return;
		// The minute starts when the list becomes done; later calls on a done list keep the time.
		if (!allDone(todos)) state.todosDoneAt = undefined;
		else if (!allDone(state.todos) || state.todosDoneAt === undefined) state.todosDoneAt = Date.now();
		state.todos = todos;
		redrawWhenDoneExpires(todos);
		state.bump();
	});

	// pi keeps idle prompt caches warm (cacheWarming, default "idle") by sending
	// a refresh shortly before they expire. A refresh restarts the cache's clock.
	pi.on("cache_warming_decision", (event, ctx) => {
		if (disposed) return;
		syncExtraUsage(ctx); // the previous refresh's usage entry is in the session by now
		state.bump();
		if (event.action !== "warm" || !state.cacheClock) return;
		state.cacheClock = { ...state.cacheClock, activeAt: Date.now() };
		state.bump();
		syncTicker();
	});

	pi.on("agent_settled", (_event, ctx) => {
		if (!tuiMode) return;
		syncExtraUsage(ctx);
		if (turnAt !== undefined && turnHeaderSaved) {
			const durationMs = Date.now() - turnAt;
			turnTimes.set(turnAt, durationMs);
			pi.appendEntry(TURN_END_ENTRY, { at: turnAt, durationMs });
			turnAt = undefined;
		}
		state.escArmedUntil = 0;
		state.lastRun = tracker.finish(performance.now()) ?? state.lastRun;
		state.runStartedAt = null;
		snapshotContext(ctx);
		state.bump();
		syncTicker();
	});

	pi.on("model_select", (_event, ctx) => {
		snapshotModel(ctx);
		snapshotContext(ctx);
		showLimits(ctx);
		if (tuiMode) void pollUsage(ctx);
		state.bump();
	});

	pi.on("thinking_level_select", (_event, ctx) => {
		snapshotModel(ctx);
		state.bump();
	});

	pi.on("session_info_changed", () => {
		state.sessionName = pi.getSessionName();
		state.bump();
	});

	pi.on("session_before_compact", () => {
		state.compactingSince = performance.now();
		state.bump();
		syncTicker();
	});

	pi.on("session_compact", (_event, ctx) => {
		state.compactingSince = null;
		// The compaction summary changes the fixed part of the context: measure it again at the next answer.
		contextOverhead = undefined;
		syncExtraUsage(ctx);
		snapshotContext(ctx);
		state.bump();
		syncTicker();
	});

	pi.on("session_compact_failed", () => {
		state.compactingSince = null;
		state.bump();
		syncTicker();
	});

	pi.on("session_tree", (_event, ctx) => {
		rebuildGroups(ctx);
		rebuildLedger(ctx);
		snapshotTodos(ctx);
		snapshotContext(ctx);
		state.bump();
	});

	// ---- command -------------------------------------------------------------

	// pi-observational-memory saves each finished step as a custom entry and draws
	// none of them: show one quiet line per step, the details when expanded.
	// They are debug detail: nothing in the chat; each step is kept with its answer's
	// header, which lists them when expanded (pi's expand key).
	for (const type of MEMORY_ENTRY_TYPES) {
		pi.registerEntryRenderer(type, (entry) => {
			const event = memoryEvent(type, entry.data);
			const anchor = turnAt ?? memoryAnchor;
			if (event && anchor !== undefined) {
				if (!memoryByTurn.has(anchor)) memoryByTurn.set(anchor, new Map());
				memoryByTurn.get(anchor)!.set(entry.id, event);
			}
			return undefined;
		});
	}

	// ---- transcript: answer headers, Markdown styling, compact tool rows ----

	/** Run start (Date.now) of the answer in progress, and finished answers' durations. */
	let turnAt: number | undefined;
	let turnHeaderSaved = false;
	/** Which tool calls sit side by side, so their rows can be drawn together. */
	const toolGroups = new ToolGroups();
	// A row opened with a click should open downwards. In pi's fullscreen view, while it follows
	// the end, growing content pushes everything up instead; pausing the follow keeps the
	// scroll position, so the row stays put and its output appears below it. This reaches
	// into pi's screen (getPrimaryScrollView is internal), guarded: if it changes, nothing happens.
	toolGroups.onOpen = () => {
		const view = (footerTui as unknown as { getPrimaryScrollView?: () => unknown } | undefined)?.getPrimaryScrollView?.() as
			| { isFollowingEnd?: boolean; scrollTop?: number; scrollTo?: (top: number, options?: { disableFollow?: boolean }) => void }
			| undefined;
		if (view?.isFollowingEnd && typeof view.scrollTop === "number" && typeof view.scrollTo === "function") {
			view.scrollTo(view.scrollTop, { disableFollow: true });
		}
	};
	let turnTimes = new Map<number, number>();
	/** Memory steps per answer (by run start), shown under its header only when expanded. */
	const memoryByTurn = new Map<number, Map<string, MemoryEvent>>();
	/** The answer the next memory steps belong to: the last header pi drew, in transcript order. */
	let memoryAnchor: number | undefined;
	pi.registerEntryRenderer(TURN_ENTRY, (entry, { expanded }, theme) => {
		const data = entry.data as TurnData | undefined;
		if (!config.enabled || typeof data?.at !== "number") return undefined;
		memoryAnchor = data.at;
		return new TurnHeaderComponent(
			() => getKit(theme, config.preset, config.icons),
			data,
			(at) => turnTimes.get(at),
			() => [...(memoryByTurn.get(data.at)?.values() ?? [])],
			expanded,
		);
	});
	pi.registerEntryRenderer(TURN_END_ENTRY, () => undefined);

	// One style object per kit, so the code-block cache in styleMarkdown keeps its hits between chunks.
	const markdownStyles = new WeakMap<Kit, MarkdownStyle>();
	const markdownStyle = (theme: Theme): MarkdownStyle => {
		const kit = getKit(theme, config.preset, config.icons);
		let style = markdownStyles.get(kit);
		if (!style) markdownStyles.set(kit, (style = buildMarkdownStyle(theme, kit)));
		return style;
	};
	const buildMarkdownStyle = (theme: Theme, kit: Kit): MarkdownStyle => {
		const { paint, fx } = kit;
		const nerd = kit.iconSet === "nerd";
		return {
			accent: paint.accent,
			secondary: paint.secondary,
			warning: paint.warning,
			info: paint.accent,
			dim: paint.dim,
			bold: (s) => `\x1b[1m${s}\x1b[22m`,
			codeBg: fx.bgAnsi(fx.palette.codeBg),
			highlight: (code, lang) => highlightCode(code, lang),
			icons: nerd
				? { note: "\uf449", warning: "\uf421", tip: "\uf400", user: "\uf4ff" }
				: { note: "i", warning: "!", tip: "*", user: "›" },
			gap: kit.gap,
		};
	};
	// pi gives timestamps only for restored user messages. A live one is announced by message_start with
	// its time, just before it is drawn: the time is queued by text and taken by the draw that follows.
	const MAX_USER_TIMES = 200;
	const pendingUserTimes = new Map<string, number[]>();
	/** The last time shown for a text, for later redraws of the same message. */
	const userTimes = new Map<string, number>();
	const textOf = (content: unknown): string | undefined =>
		typeof content === "string"
			? content
			: Array.isArray(content)
				? content.map((part: { type?: string; text?: string }) => (part?.type === "text" ? (part.text ?? "") : "")).join("")
				: undefined;
	const noteUserMessage = (message: { content?: unknown; timestamp?: number }) => {
		const text = textOf(message.content);
		if (text === undefined) return;
		const queue = pendingUserTimes.get(text) ?? [];
		queue.push(typeof message.timestamp === "number" ? message.timestamp : Date.now());
		pendingUserTimes.delete(text);
		pendingUserTimes.set(text, queue);
		for (const key of pendingUserTimes.keys()) {
			if (pendingUserTimes.size <= MAX_USER_TIMES) break;
			pendingUserTimes.delete(key);
		}
	};
	const userTimeOf = (text: string): number => {
		const queued = pendingUserTimes.get(text)?.shift();
		if (queued !== undefined) {
			userTimes.set(text, queued);
			if (userTimes.size > MAX_USER_TIMES) userTimes.delete(userTimes.keys().next().value!);
			return queued;
		}
		const known = userTimes.get(text);
		if (known !== undefined) return known;
		const now = Date.now();
		userTimes.set(text, now);
		return now;
	};
	pi.registerMarkdownTransformer(
		(markdown, { messageType, availableWidth, timestamp }) => {
			if (!config.enabled || !themeOf) return markdown;
			// Hidden thinking: nothing for pi to draw (pi's own Ctrl+T shows a "Thinking…" label instead).
			if (messageType === "assistant-thinking") return config.showThinking ? markdown : "";
			const style = markdownStyle(themeOf());
			if (messageType === "assistant") return styleMarkdown(markdown, availableWidth, style);
			const saved = timestamp ? Date.parse(timestamp) : Number.NaN;
			const at = Number.isNaN(saved) ? userTimeOf(markdown) : saved;
			return userHeader(markdown, clockTime(at), style, availableWidth);
		},
		{ messageTypes: ["user", "assistant", "assistant-thinking"] },
	);

	pi.registerToolRenderer(compactToolRenderer((theme) => getKit(theme, config.preset, config.icons), home, () => config.enabled, toolGroups, () => config.footer.timer));

	// ---- Claude subscription limits -------------------------------------------

	const limitsByProvider = new Map<string, Limits>();
	let usageTimer: ReturnType<typeof setInterval> | undefined;
	/** Shared by every pi window: they ask the endpoint once between them, and a reload shows the last reading at once. */
	const usageFile = join(getAgentDir(), "tau-usage.json");
	const readUsageFile = (): unknown => {
		try {
			return JSON.parse(readFileSync(usageFile, "utf8"));
		} catch {
			return undefined;
		}
	};
	const updateUsageFile = (provider: string, patch: UsageCacheEntry) => {
		try {
			const tmp = `${usageFile}.${process.pid}.tmp`;
			writeFileSync(tmp, JSON.stringify(withUsageCacheEntry(readUsageFile(), provider, patch)));
			renameSync(tmp, usageFile);
		} catch {
			// the cache is an optimisation; without it each window just asks for itself
		}
	};

	/** The provider id when the current model runs on a Claude subscription login, else undefined. */
	const claudeSubscription = (ctx: ExtensionContext): string | undefined => {
		const model = ctx.model;
		if (!model || model.api !== "anthropic-messages") return undefined;
		try {
			return ctx.modelRegistry.isUsingOAuth(model) ? model.provider : undefined;
		} catch {
			return undefined;
		}
	};

	const showLimits = (ctx: ExtensionContext) => {
		const provider = claudeSubscription(ctx);
		state.limits = provider ? limitsByProvider.get(provider) : undefined;
		state.bump();
	};

	// Every Claude answer carries its account's limits in its headers: free and live.
	// They are sorted by organisation, so a second login (the memory extension's) never mixes in.
	const limitsRouter = new LimitsRouter();
	const takeHeaderLimits = (ctx: ExtensionContext) => {
		const provider = claudeSubscription(ctx);
		const reading = provider ? limitsRouter.limitsFor(provider) : undefined;
		if (!provider || !reading) return;
		const merged = mergeLimits(limitsByProvider.get(provider), reading);
		limitsByProvider.set(provider, merged);
		updateUsageFile(provider, { limits: merged });
		showLimits(ctx);
	};
	// The stream event that teaches the organisation is wanted once per request. A handler registered
	// for the whole session makes pi emit an async event per streamed chunk, so it is added only
	// while a response is waiting for it.
	let stopStreamListenerFn: (() => void) | undefined;
	const stopStreamListener = () => {
		stopStreamListenerFn?.();
		stopStreamListenerFn = undefined;
	};
	const listenForStream = () => {
		if (stopStreamListenerFn || disposed) return;
		stopStreamListenerFn = pi.on("provider_stream_event", (event, ctx) => {
			if (!limitsRouter.stream(event.provider, event.model)) return;
			stopStreamListener();
			const org = limitsRouter.orgFor(event.provider);
			if (org) updateUsageFile(event.provider, { org });
			takeHeaderLimits(ctx);
		});
	};
	pi.on("before_provider_request", (event) => {
		stopStreamListener();
		const model = (event.payload as { model?: unknown } | undefined)?.model;
		limitsRouter.request(typeof model === "string" ? model : undefined, Date.now());
	});
	pi.on("after_provider_response", (event, ctx) => {
		if (disposed) return;
		if (limitsRouter.response(event.headers, Date.now())) takeHeaderLimits(ctx);
		if (limitsRouter.awaitingStream) listenForStream();
	});

	/**
	 * Asks the usage endpoint (what Claude Code's /usage reads) when no window has a
	 * fresh reading, e.g. before a new window's first answer; quiet on any failure.
	 */
	const pollUsage = async (ctx: ExtensionContext) => {
		if (disposed) return;
		const provider = claudeSubscription(ctx);
		if (!provider) return;
		// Another window's reading first: shown at once, and maybe no need to ask.
		const shared = usageCacheEntry(readUsageFile(), provider);
		if (shared.org && !limitsRouter.orgFor(provider)) limitsRouter.setOrg(provider, shared.org);
		if (shared.limits) {
			limitsByProvider.set(provider, mergeLimits(limitsByProvider.get(provider), shared.limits));
			showLimits(ctx);
		}
		const now = Date.now();
		const fresh = (limitsByProvider.get(provider)?.observedAt ?? 0) > now - USAGE_POLL_MS;
		if (fresh || now < (shared.pausedUntil ?? 0) || !usageDue(shared.askedAt, now)) return;
		updateUsageFile(provider, { askedAt: now });
		try {
			const token = await ctx.modelRegistry.getApiKeyForProvider(provider);
			if (!token || disposed) return;
			const response = await fetch(USAGE_URL, {
				headers: { Authorization: `Bearer ${token}`, ...USAGE_HEADERS },
				signal: AbortSignal.timeout(8_000),
			});
			if (!response.ok) {
				// 429: shared with Claude Code, back off; other errors: try again later too.
				// Every window pauses; the last reading stays on screen.
				updateUsageFile(provider, { pausedUntil: Date.now() + (response.status === 429 ? 3 : 1) * USAGE_POLL_MS });
				return;
			}
			const reading = fromAnthropicUsage(await response.json(), Date.now());
			if (!reading || disposed) return;
			const merged = mergeLimits(limitsByProvider.get(provider), reading);
			limitsByProvider.set(provider, merged);
			updateUsageFile(provider, { limits: merged });
			showLimits(ctx);
		} catch {
			updateUsageFile(provider, { pausedUntil: Date.now() + USAGE_POLL_MS });
		}
	};

	const startUsagePolling = (ctx: ExtensionContext) => {
		stopUsagePolling();
		void pollUsage(ctx);
		usageTimer = setInterval(() => void pollUsage(ctx), USAGE_POLL_MS);
		usageTimer.unref?.();
	};

	const stopUsagePolling = () => {
		if (usageTimer) clearInterval(usageTimer);
		usageTimer = undefined;
	};

	// Alt+V: how much the dock shows (compact / normal / full), remembered in tau.json.
	pi.registerShortcut("alt+v", {
		description: "Tau: dock size (compact / normal / full)",
		handler: async (ctx) => {
			if (!config.enabled) return;
			const size = nextDockSize(config.dockSize);
			applyConfig(applySetting(config, "dockSize", size), ctx);
			ctx.ui.notify(`Dock: ${size}`, "info");
			state.bump();
		},
	});

	// Alt+A: Tau's agent inspector: every subagent, what it is doing, steer and stop.
	pi.registerShortcut("alt+a", {
		description: "Tau: agent inspector (every subagent: model, cost, steps; steer and stop)",
		handler: async (ctx) => {
			const f = fleet;
			if (!f || !isTui(ctx)) {
				// Without the TUI inspector: pi-subagents' text view, when that package is loaded.
				if (pi.getCommands().some((c) => c.name === "subagents-fleet")) pi.sendUserMessage("/subagents-fleet", { expandPromptTemplates: true });
				else ctx.ui.notify("tau: the agent inspector needs the interactive terminal and pi-subagents", "warning");
				return;
			}
			await openInspector(ctx, { fleet: f, config: getConfig, now: () => Date.now(), refresh: () => subagents?.refresh() });
		},
	});

	pi.registerCommand("tau", {
		description: "Tau interface: settings, keys, on/off, theme, perf",
		getArgumentCompletions: (prefix: string) =>
			["keys", "on", "off", ...THEME_IDS, "perf", "perf off"]
				.filter((v) => v.startsWith(prefix))
				.map((v) => ({ value: v, label: v })),
		handler: async (args, ctx) => {
			const arg = args.trim().toLowerCase();
			if (arg === "") {
				if (!isTui(ctx)) {
					ctx.ui.notify("tau: settings need the interactive terminal", "error");
					return;
				}
				await openSettings(ctx, getConfig, (next) => applyConfig(next, ctx));
				return;
			}
			if (arg === "keys") {
				if (!isTui(ctx)) {
					ctx.ui.notify(`tau: Alt+V dock size · Alt+A agent inspector · ${keyText("app.tools.expand")} expand · /tau settings · /hotkeys all keys`, "info");
					return;
				}
				await openKeys(ctx, getConfig);
				return;
			}
			if (arg === "on" || arg === "off") {
				applyConfig(applySetting(config, "enabled", arg), ctx);
				ctx.ui.notify(`tau: ${arg}`, "info");
				return;
			}
			const themeArg = arg.replace(/^theme\s+/, "");
			if ((THEME_IDS as readonly string[]).includes(themeArg)) {
				// The same theme again still sets pi's theme: the way to adopt it from pi's own.
				if (config.enabled && config.preset === themeArg && config.piTheme) void applyPiTheme(themeArg, ctx);
				applyConfig(applySetting(config, "preset", themeArg), ctx);
				ctx.ui.notify(`tau: theme ${themeArg}`, "info");
				return;
			}
			if (themeArg === "calm" || themeArg === "bold" || themeArg === "mono") {
				ctx.ui.notify(`tau: the ${themeArg} look was removed. Themes: ${THEME_IDS.join(", ")}`, "warning");
				return;
			}
			if (arg === "perf") {
				if (!perf.enabled) {
					perf.enabled = true;
					perf.reset();
					ctx.ui.notify("tau: render timing on. Use pi for a bit, then run /tau perf again.", "info");
					return;
				}
				ctx.ui.notify(["tau render timing:", ...perf.report()].join("\n"), "info");
				return;
			}
			if (arg === "perf off") {
				perf.enabled = false;
				ctx.ui.notify("tau: render timing off", "info");
				return;
			}
			ctx.ui.notify(`Usage: /tau [on|off|<theme>|perf|perf off]. Themes: ${THEME_IDS.join(", ")}`, "error");
		},
	});
}

/**
 * Context files pi loaded: system-prompt files that exist, plus every file the
 * system prompt embeds with a path="…" attribute (AGENTS.md, CLAUDE.md, …).
 */
function contextFiles(ctx: ExtensionContext, home: string): string[] {
	const found: string[] = [];
	const add = (path: string) => {
		const shown = path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
		if (!found.includes(shown)) found.push(shown);
	};
	for (const dir of [getAgentDir(), join(ctx.cwd, ".pi")]) {
		for (const name of ["SYSTEM.md", "APPEND_SYSTEM.md"]) {
			const path = join(dir, name);
			if (existsSync(path)) add(path);
		}
	}
	for (const match of ctx.getSystemPrompt().matchAll(/<[a-z_]+ path="([^"]+\.md)"/g)) {
		if (match[1]) add(match[1]);
	}
	return found;
}

/** Swap pi's compaction block drawing once per process; Tau sets `current`. */
function installCompactionHook(): { current: ((block: never) => boolean) | undefined } {
	const KEY = Symbol.for("tau.compactionHook");
	const store = globalThis as unknown as Record<symbol, { current: ((block: never) => boolean) | undefined }>;
	if (store[KEY]) return store[KEY];
	const hook: { current: ((block: never) => boolean) | undefined } = { current: undefined };
	store[KEY] = hook;
	const proto = (CompactionSummaryMessageComponent as unknown as { prototype?: Record<string, unknown> } | undefined)?.prototype;
	const original = proto?.updateDisplay;
	if (!proto || typeof original !== "function") return hook; // pi changed: leave its block alone
	proto.updateDisplay = function (this: { bgFn?: unknown; tauBg?: unknown; tauPadX?: number; paddingX: number; paddingY: number; setBgFn(fn: unknown): void }) {
		if (this.tauBg === undefined) this.tauBg = this.bgFn ?? null;
		if (this.tauPadX === undefined) this.tauPadX = this.paddingX;
		try {
			if (hook.current?.(this as never)) return;
		} catch {
			// fall through to pi's own drawing
		}
		this.setBgFn(this.tauBg ?? undefined);
		this.paddingY = 1;
		this.paddingX = this.tauPadX;
		(original as () => void).call(this);
	};
	return hook;
}
