// Snapshot of everything the chrome displays. Event handlers update it and bump
// `version`; components compare versions instead of re-reading pi on every frame.

import type { CacheClock } from "../core/cache.ts";
import type { Inventory } from "../core/inventory.ts";
import type { Limits } from "../integrations/limits.ts";
import type { Todo } from "../integrations/todos.ts";
import type { RunSummary } from "../core/telemetry.ts";
import { UsageLedger } from "../core/ledger.ts";
import type { ThinkingLevel } from "./design.ts";

export interface ContextSnapshot {
	readonly percent: number | null;
	readonly tokens: number | null;
	readonly window: number;
}

export class LiveState {
	version = 0;
	cwd = "";
	sessionName: string | undefined;
	modelId: string | undefined;
	modelProvider: string | undefined;
	/** Tokens at which context gets compacted, if known. */
	compactionAt: number | undefined;
	inventory: Inventory | undefined;
	/** When the prompt cache was last touched and how long it stays warm. */
	cacheClock: CacheClock | undefined;
	/** pi's quietStartup setting allows Tau to replace the loaded-resource listing. */
	quietStartup = false;
	thinking: ThinkingLevel = "off";
	context: ContextSnapshot | undefined;
	readonly ledger = new UsageLedger();
	/** performance.now() when the current run started, or null when idle. */
	runStartedAt: number | null = null;
	/** Running background work, for the footer recap. */
	/** jobs: builds, tests…; services: dev servers (see isService); agents: background agents. */
	recap: { readonly jobs: number; readonly services: number; readonly agents: number } = { jobs: 0, services: 0, agents: 0 };
	/** rpiv-todo's current list, if any. */
	todos: readonly Todo[] | undefined;
	/** Subscription limits of the current provider (Claude Pro/Max), if known. */
	limits: Limits | undefined;
	/** Date.now() when every todo became done; 0 when the list was already done in the saved session. */
	todosDoneAt: number | undefined;
	/** Wall-clock time until which a second Esc stops the run (0 when not armed). */
	escArmedUntil = 0;
	/** performance.now() when compaction started, or null. */
	compactingSince: number | null = null;
	lastRun: RunSummary | undefined;

	private listeners = new Set<() => void>();

	/** Marks the state as changed and asks subscribed components to re-render. */
	bump(): void {
		this.version++;
		for (const listener of this.listeners) listener();
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}
}
