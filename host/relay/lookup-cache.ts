type Kept<Value> = { value: Value; until: number };

export type LookupCacheOptions<Value = unknown> = {
	ttlMilliseconds?: number;
	maxEntries?: number;
	now?: () => number;
	shouldCache?: (value: Value) => boolean;
};

const defaultTTLMilliseconds = 60_000;
const defaultMaxEntries = 1024;

export class LookupCache<Value> {
	private readonly kept = new Map<string, Kept<Value>>();
	private readonly reading = new Map<string, Promise<Value>>();
	private readonly ttlMilliseconds: number;
	private readonly maxEntries: number;
	private readonly now: () => number;
	private readonly shouldCache: (value: Value) => boolean;
	private generation = 0;

	constructor(
		private readonly read: (key: string) => Promise<Value>,
		options: LookupCacheOptions<Value> = {}
	) {
		this.ttlMilliseconds = options.ttlMilliseconds ?? defaultTTLMilliseconds;
		this.maxEntries = Math.max(1, options.maxEntries ?? defaultMaxEntries);
		this.now = options.now ?? Date.now;
		this.shouldCache = options.shouldCache ?? (() => true);
	}

	get(key: string): Promise<Value> {
		const held = this.kept.get(key);
		if (held) {
			if (held.until > this.now()) return Promise.resolve(held.value);
			this.kept.delete(key);
		}
		const inFlight = this.reading.get(key);
		if (inFlight) return inFlight;

		const readGeneration = this.generation;
		const pending = this.read(key)
			.then((value) => {
				if (this.generation === readGeneration && this.shouldCache(value)) this.remember(key, value);
				return value;
			})
			.finally(() => {
				if (this.reading.get(key) === pending) this.reading.delete(key);
			});
		this.reading.set(key, pending);
		return pending;
	}

	forget(key: string): void {
		this.generation += 1;
		this.kept.delete(key);
		this.reading.delete(key);
	}

	forgetAll(): void {
		this.generation += 1;
		this.kept.clear();
		this.reading.clear();
	}

	private remember(key: string, value: Value): void {
		this.kept.delete(key);
		this.kept.set(key, { value, until: this.now() + this.ttlMilliseconds });
		while (this.kept.size > this.maxEntries) {
			const oldest = this.kept.keys().next();
			if (oldest.done) return;
			this.kept.delete(oldest.value);
		}
	}
}
