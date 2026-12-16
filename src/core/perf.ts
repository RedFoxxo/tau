// Opt-in render timing. When disabled, `time` is a direct call with no clock reads.

const SAMPLE_SIZE = 512;

class Samples {
	private readonly buffer = new Float64Array(SAMPLE_SIZE);
	private count = 0;
	private next = 0;
	hits = 0;

	push(value: number): void {
		this.buffer[this.next] = value;
		this.next = (this.next + 1) % SAMPLE_SIZE;
		if (this.count < SAMPLE_SIZE) this.count++;
	}

	stats(): { n: number; avgUs: number; p99Us: number; hits: number } {
		const values = Array.from(this.buffer.subarray(0, this.count)).sort((a, b) => a - b);
		const avg = values.reduce((sum, v) => sum + v, 0) / Math.max(1, values.length);
		const p99 = values[Math.min(values.length - 1, Math.floor(values.length * 0.99))] ?? 0;
		return { n: values.length, avgUs: avg * 1_000, p99Us: p99 * 1_000, hits: this.hits };
	}
}

export class Perf {
	enabled = false;
	private readonly samples = new Map<string, Samples>();

	time<T>(name: string, fn: () => T): T {
		if (!this.enabled) return fn();
		const start = performance.now();
		const result = fn();
		this.get(name).push(performance.now() - start);
		return result;
	}

	/** Records a render served from cache. */
	hit(name: string): void {
		if (this.enabled) this.get(name).hits++;
	}

	reset(): void {
		this.samples.clear();
	}

	report(): string[] {
		if (this.samples.size === 0) return ["No samples yet. Use pi for a moment, then run /tau perf again."];
		const lines: string[] = [];
		for (const [name, s] of this.samples) {
			const st = s.stats();
			lines.push(
				`${name.padEnd(8)} renders ${String(st.n).padStart(4)}  cached ${String(st.hits).padStart(5)}  avg ${st.avgUs.toFixed(1)}µs  p99 ${st.p99Us.toFixed(1)}µs`,
			);
		}
		return lines;
	}

	private get(name: string): Samples {
		let s = this.samples.get(name);
		if (!s) {
			s = new Samples();
			this.samples.set(name, s);
		}
		return s;
	}
}
