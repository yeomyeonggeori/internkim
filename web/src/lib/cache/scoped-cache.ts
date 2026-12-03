import { registerSignOutCleanup } from '$lib/sign-out-cleanup';

export class BoundedLRUCache<Value> {
	private readonly entries = new Map<string, Value>();
	private readonly maxEntries: number;

	constructor(maxEntries: number) {
		this.maxEntries = Math.max(1, maxEntries);
	}

	get size(): number {
		return this.entries.size;
	}

	has(key: string): boolean {
		return this.entries.has(key);
	}

	get(key: string): Value | undefined {
		const value = this.entries.get(key);
		if (value === undefined) return undefined;
		this.entries.delete(key);
		this.entries.set(key, value);
		return value;
	}

	set(key: string, value: Value): void {
		if (this.entries.has(key)) {
			this.entries.delete(key);
		} else if (this.entries.size >= this.maxEntries) {
			const oldestKey = this.entries.keys().next().value;
			if (oldestKey !== undefined) this.entries.delete(oldestKey);
		}
		this.entries.set(key, value);
	}

	delete(key: string): boolean {
		return this.entries.delete(key);
	}

	clear(): void {
		this.entries.clear();
	}

	keys(): IterableIterator<string> {
		return this.entries.keys();
	}

	values(): IterableIterator<Value> {
		return this.entries.values();
	}
}

export type ScopedCacheOptions = {
	maxEntries?: number;
	ttlMs?: number;
	clearOnSignOut?: boolean;
	now?: () => number;
};

export type ScopedCache<Value> = {
	get: (key: string) => Value | undefined;
	set: (key: string, value: Value) => void;
	delete: (key: string) => boolean;
	clear: () => void;
	readonly size: number;
};

export function createScopedCache<Value>(options: ScopedCacheOptions = {}): ScopedCache<Value> {
	const { maxEntries = 4, ttlMs, clearOnSignOut = true, now = () => Date.now() } = options;
	const entries = new BoundedLRUCache<{ value: Value; expiresAt: number }>(maxEntries);

	const clear = () => {
		entries.clear();
	};

	if (clearOnSignOut) {
		registerSignOutCleanup(clear);
	}

	return {
		get(key: string): Value | undefined {
			if (!key) return undefined;
			const entry = entries.get(key);
			if (!entry) return undefined;
			if (ttlMs !== undefined && now() >= entry.expiresAt) {
				entries.delete(key);
				return undefined;
			}
			return entry.value;
		},
		set(key: string, value: Value): void {
			if (!key) return;
			const expiresAt = ttlMs !== undefined ? now() + ttlMs : Number.POSITIVE_INFINITY;
			entries.set(key, { value, expiresAt });
		},
		delete(key: string): boolean {
			if (!key) return false;
			return entries.delete(key);
		},
		clear,
		get size(): number {
			return entries.size;
		}
	};
}

export type TTLFetchMemoOptions<Value> = {
	ttlMs: number;
	maxScopes?: number;
	clearOnSignOut?: boolean;
	clone?: (value: Value) => Value;
	now?: () => number;
};

export type TTLFetchMemo<Value> = {
	getOrLoad: (scope: string, loader: () => Promise<Value>, forceRefresh?: boolean) => Promise<Value>;
	prime: (scope: string, value: Value) => void;
	invalidate: (scope?: string) => void;
};

export function createTTLFetchMemo<Value>(options: TTLFetchMemoOptions<Value>): TTLFetchMemo<Value> {
	const {
		ttlMs,
		maxScopes = 4,
		clearOnSignOut = true,
		clone = (value: Value) => value,
		now = () => Date.now()
	} = options;
	const values = new BoundedLRUCache<{ value: Value; expiresAt: number }>(maxScopes);
	const inFlight = new Map<string, Promise<Value>>();
	let generation = 0;

	const invalidate = (scope?: string) => {
		generation += 1;
		if (scope) {
			values.delete(scope);
			inFlight.delete(scope);
		} else {
			values.clear();
			inFlight.clear();
		}
	};

	if (clearOnSignOut) {
		registerSignOutCleanup(() => invalidate());
	}

	return {
		async getOrLoad(scope: string, loader: () => Promise<Value>, forceRefresh = false): Promise<Value> {
			if (!scope) {
				return clone(await loader());
			}
			if (!forceRefresh) {
				const cached = values.get(scope);
				if (cached && now() < cached.expiresAt) {
					return clone(cached.value);
				}
				const existing = inFlight.get(scope);
				if (existing) {
					return clone(await existing);
				}
			}
			const startedGeneration = generation;
			const request = loader().then((loaded) => {
				if (generation === startedGeneration) {
					values.set(scope, { value: clone(loaded), expiresAt: now() + ttlMs });
				}
				return loaded;
			});
			inFlight.set(scope, request);
			try {
				return clone(await request);
			} finally {
				if (inFlight.get(scope) === request) {
					inFlight.delete(scope);
				}
			}
		},
		prime(scope: string, value: Value): void {
			if (!scope) return;
			values.set(scope, { value: clone(value), expiresAt: now() + ttlMs });
		},
		invalidate
	};
}
