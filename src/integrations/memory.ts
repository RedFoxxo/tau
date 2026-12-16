// Reads what pi-observational-memory saves, without touching the package. Each
// finished worker step appends a custom session entry (observations recorded,
// reflections recorded, observations dropped); the package draws none of them,
// so Tau registers renderers for these types and shows one quiet line each.
// Its own routine pop-ups are switched off with showWorkerNotifications: false.

export const MEMORY_ENTRY_TYPES = ["om.observations.recorded", "om.reflections.recorded", "om.observations.dropped"] as const;

export interface MemoryItem {
	readonly text: string;
	/** High or critical relevance (observations only). */
	readonly important: boolean;
}

export interface MemoryEvent {
	/** "3 observations saved" */
	readonly headline: string;
	/** What was saved, shown when the entry is expanded. */
	readonly items: readonly MemoryItem[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The event a memory entry describes, or undefined when it is not one Tau knows. */
export function memoryEvent(customType: string, data: unknown): MemoryEvent | undefined {
	if (!data || typeof data !== "object") return undefined;
	const d = data as Record<string, unknown>;
	switch (customType) {
		case "om.observations.recorded": {
			const items = contents(d.observations, (o) => o.relevance === "high" || o.relevance === "critical");
			return items && { headline: `${plural(items.length, "observation")} saved`, items };
		}
		case "om.reflections.recorded": {
			const items = contents(d.reflections, () => false);
			return items && { headline: `${plural(items.length, "reflection")} saved`, items };
		}
		case "om.observations.dropped": {
			const ids = d.observationIds;
			if (!Array.isArray(ids) || ids.length === 0) return undefined;
			return { headline: `${plural(ids.length, "old observation")} dropped`, items: [] };
		}
		default:
			return undefined;
	}
}

/** The `content` of each record, or undefined when the list is empty or malformed. */
function contents(list: unknown, important: (record: Record<string, unknown>) => boolean): MemoryItem[] | undefined {
	if (!Array.isArray(list) || list.length === 0) return undefined;
	const items: MemoryItem[] = [];
	for (const raw of list) {
		if (!raw || typeof raw !== "object") return undefined;
		const record = raw as Record<string, unknown>;
		if (typeof record.content !== "string" || record.content.length === 0) return undefined;
		items.push({ text: record.content, important: important(record) });
	}
	return items;
}
