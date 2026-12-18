// Reads a subagent's pi session file (pi's own JSONL session format) into what
// the inspector shows: its steps (thinking, text, tool calls with the size of
// their result or the error), usage totals, model, thinking level and the tool
// it is running now. Reads incrementally: each read() only parses the bytes
// appended since the last one, so following a live worker stays cheap.

import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { stripControl } from "../core/text.ts";

export type Step =
	| { readonly kind: "thinking"; readonly text: string }
	| { readonly kind: "text"; readonly text: string }
	| ToolStep;

export interface ToolStep {
	readonly kind: "tool";
	readonly id: string;
	readonly name: string;
	readonly args: Readonly<Record<string, unknown>>;
	/** undefined while it runs. */
	ok?: boolean;
	/** Lines in its result. */
	lines?: number;
	/** First line of the result when it failed. */
	error?: string;
}

export interface SessionStats {
	provider?: string;
	model?: string;
	effort?: string;
	/** The first user message: the task the worker was given. */
	task?: string;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
	turns: number;
	tools: number;
	/** Tokens in the context after the latest reply. */
	contextTokens: number;
	startedAt?: number;
	lastAt?: number;
}

/** At most this much is parsed per read, so one huge file never stalls a frame; the rest comes next read. */
const MAX_CHUNK = 4 * 1024 * 1024;

export class SessionLog {
	readonly path: string;
	readonly steps: Step[] = [];
	readonly stats: SessionStats = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0, tools: 0, contextTokens: 0 };
	/** Bumped whenever something new was read. */
	version = 0;
	/** Set when the file could not be read. */
	error: string | undefined;

	private offset = 0;
	private partial = "";
	/** Keeps a character split across two reads whole. */
	private decoder = new StringDecoder("utf8");
	private readonly tools = new Map<string, ToolStep>();

	constructor(path: string) {
		this.path = path;
	}

	/** The tool it is running now: the latest call without a result. */
	get current(): ToolStep | undefined {
		for (let i = this.steps.length - 1; i >= 0; i--) {
			const step = this.steps[i]!;
			if (step.kind === "tool") return step.ok === undefined ? step : undefined;
		}
		return undefined;
	}

	/** Reads what was appended since last time; true when anything changed. */
	read(): boolean {
		let fd: number | undefined;
		try {
			fd = openSync(this.path, "r");
			const size = fstatSync(fd).size;
			if (size < this.offset) this.reset(); // rewritten from scratch
			if (size === this.offset) return false;
			const length = Math.min(MAX_CHUNK, size - this.offset);
			const buffer = Buffer.alloc(length);
			const got = readSync(fd, buffer, 0, length, this.offset);
			this.offset += got;
			const text = this.partial + this.decoder.write(buffer.subarray(0, got));
			const lines = text.split("\n");
			this.partial = lines.pop() ?? ""; // an unfinished last line waits for the next read
			for (const line of lines) if (line.trim()) this.ingest(line);
			this.error = undefined;
			this.version++;
			return true;
		} catch (error) {
			const message = (error as NodeJS.ErrnoException).code ?? String(error);
			const changed = this.error !== message;
			this.error = message;
			return changed;
		} finally {
			if (fd !== undefined) closeSync(fd);
		}
	}

	private reset(): void {
		this.offset = 0;
		this.partial = "";
		this.decoder = new StringDecoder("utf8");
		this.steps.length = 0;
		this.tools.clear();
		Object.assign(this.stats, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0, tools: 0, contextTokens: 0 });
	}

	private ingest(line: string): void {
		let entry: Record<string, unknown>;
		try {
			entry = JSON.parse(line) as Record<string, unknown>;
		} catch {
			return; // a torn or foreign line
		}
		const at = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : Number.NaN;
		if (Number.isFinite(at)) {
			this.stats.startedAt ??= at;
			this.stats.lastAt = at;
		}
		switch (entry.type) {
			case "model_change":
				if (typeof entry.provider === "string") this.stats.provider = entry.provider;
				if (typeof entry.modelId === "string") this.stats.model = entry.modelId;
				return;
			case "thinking_level_change":
				if (typeof entry.thinkingLevel === "string") this.stats.effort = entry.thinkingLevel;
				return;
			case "message":
				this.message(entry.message as Record<string, unknown> | undefined);
				return;
		}
	}

	private message(message: Record<string, unknown> | undefined): void {
		if (!message) return;
		const content = Array.isArray(message.content) ? (message.content as Array<Record<string, unknown>>) : [];
		if (message.role === "user" && this.stats.task === undefined) {
			const text = typeof message.content === "string" ? message.content : content.map((p) => (p.type === "text" ? String(p.text ?? "") : "")).join("");
			if (text.trim()) this.stats.task = text.trim();
			return;
		}
		if (message.role === "assistant") {
			if (typeof message.provider === "string") this.stats.provider = message.provider;
			if (typeof message.model === "string") this.stats.model = message.model;
			const usage = message.usage as Record<string, unknown> | undefined;
			if (usage) {
				const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
				const cost = usage.cost as Record<string, unknown> | number | undefined;
				this.stats.input += n(usage.input);
				this.stats.output += n(usage.output);
				this.stats.cacheRead += n(usage.cacheRead);
				this.stats.cacheWrite += n(usage.cacheWrite);
				this.stats.cost += typeof cost === "number" ? cost : n(cost?.total);
				this.stats.contextTokens = n(usage.totalTokens) || n(usage.input) + n(usage.output) + n(usage.cacheRead) + n(usage.cacheWrite);
			}
			this.stats.turns++;
			for (const part of content) {
				if (part.type === "thinking" && typeof part.thinking === "string" && part.thinking.trim()) {
					this.steps.push({ kind: "thinking", text: part.thinking.trim().slice(0, MAX_STEP_TEXT) });
				} else if (part.type === "text" && typeof part.text === "string" && part.text.trim()) {
					this.steps.push({ kind: "text", text: part.text.trim().slice(0, MAX_STEP_TEXT) });
				} else if (part.type === "toolCall" && typeof part.name === "string") {
					const args = capArgs(part.arguments);
					// The name is drawn as is in places, so it loses any control codes here.
					const step: ToolStep = { kind: "tool", id: String(part.id ?? `call-${this.stats.tools}`), name: stripControl(part.name).replace(/\s+/g, " ").trim() || "tool", args };
					this.steps.push(step);
					this.tools.set(step.id, step);
					this.stats.tools++;
				}
			}
			return;
		}
		if (message.role === "toolResult") {
			const step = this.tools.get(String(message.toolCallId ?? ""));
			if (!step) return;
			const text = content.map((p) => (p.type === "text" ? String(p.text ?? "") : "")).join("");
			step.ok = message.isError !== true;
			step.lines = text ? text.split("\n").length : 0;
			if (!step.ok) step.error = text.split("\n").find((l) => l.trim())?.trim();
			this.tools.delete(step.id); // done: nothing will update it again
		}
	}
}

/** Steps are kept for every subagent of a session; a long file written by a tool call is not kept whole. */
const MAX_STEP_TEXT = 8_000;
const MAX_ARG_TEXT = 2_000;

function capArgs(raw: unknown): Record<string, unknown> {
	if (!raw || typeof raw !== "object") return {};
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(raw)) out[key] = typeof value === "string" && value.length > MAX_ARG_TEXT ? value.slice(0, MAX_ARG_TEXT) : value;
	return out;
}
