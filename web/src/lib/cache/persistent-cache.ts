import { registerSignOutCleanup } from '$lib/sign-out-cleanup';
import { BoundedLRUCache } from './scoped-cache';

const DEFAULT_MAX_ENTRIES = 4;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

type StoredEnvelope<Value> = {
	v: 1;
	savedAt: number;
	value: Value;
};

export type PersistentCacheOptions<Value> = {
	storagePrefix: string;
	maxEntries?: number;
	ttlMs?: number;
	clearOnSignOut?: boolean;
	validate?: (raw: unknown) => Value | null;
	now?: () => number;
};

export type PersistentCache<Value> = {
	get: (key: string) => Value | undefined;
	set: (key: string, value: Value) => void;
	delete: (key: string) => void;
	clear: () => void;
};

function browserStorage(): Storage | null {
	if (typeof window === 'undefined') return null;
	try {
		return window.localStorage ?? null;
	} catch {
		return null;
	}
}

export function createPersistentCache<Value>(options: PersistentCacheOptions<Value>): PersistentCache<Value> {
	const {
		storagePrefix,
		maxEntries = DEFAULT_MAX_ENTRIES,
		ttlMs = DEFAULT_TTL_MS,
		clearOnSignOut = true,
		validate,
		now = () => Date.now()
	} = options;
	const memory = new BoundedLRUCache<{ value: Value; savedAt: number }>(maxEntries);

	function storageKey(key: string): string {
		return `${storagePrefix}${encodeURIComponent(key)}`;
	}

	function isExpired(savedAt: number): boolean {
		return ttlMs > 0 && now() - savedAt >= ttlMs;
	}

	function pruneStorage(storage: Storage): void {
		try {
			const owned: Array<{ key: string; savedAt: number }> = [];
			for (let index = 0; index < storage.length; index += 1) {
				const key = storage.key(index);
				if (!key || !key.startsWith(storagePrefix)) continue;
				let savedAt = 0;
				try {
					const parsed = JSON.parse(storage.getItem(key) ?? '') as Partial<StoredEnvelope<unknown>>;
					if (typeof parsed.savedAt === 'number') savedAt = parsed.savedAt;
				} catch {
					savedAt = 0;
				}
				owned.push({ key, savedAt });
			}
			if (owned.length <= maxEntries) return;
			owned.sort((left, right) => left.savedAt - right.savedAt);
			for (const entry of owned.slice(0, owned.length - maxEntries)) {
				storage.removeItem(entry.key);
			}
		} catch {
			// Best-effort storage hygiene.
		}
	}

	function clear(): void {
		memory.clear();
		const storage = browserStorage();
		if (!storage) return;
		try {
			const keys: string[] = [];
			for (let index = 0; index < storage.length; index += 1) {
				const key = storage.key(index);
				if (key?.startsWith(storagePrefix)) keys.push(key);
			}
			for (const key of keys) storage.removeItem(key);
		} catch {
			// Ignore storage errors during cleanup.
		}
	}

	if (clearOnSignOut) {
		registerSignOutCleanup(clear);
	}

	return {
		get(key: string): Value | undefined {
			if (!key) return undefined;
			const held = memory.get(key);
			if (held) {
				if (!isExpired(held.savedAt)) return held.value;
				memory.delete(key);
			}
			const storage = browserStorage();
			if (!storage) return undefined;
			const fullKey = storageKey(key);
			try {
				const raw = storage.getItem(fullKey);
				if (!raw) return undefined;
				const parsed = JSON.parse(raw) as Partial<StoredEnvelope<unknown>>;
				if (parsed.v !== 1 || typeof parsed.savedAt !== 'number' || isExpired(parsed.savedAt)) {
					storage.removeItem(fullKey);
					return undefined;
				}
				const value = validate ? validate(parsed.value) : (parsed.value as Value);
				if (value === null || value === undefined) {
					storage.removeItem(fullKey);
					return undefined;
				}
				memory.set(key, { value, savedAt: parsed.savedAt });
				return value;
			} catch {
				try {
					storage.removeItem(fullKey);
				} catch {}
				return undefined;
			}
		},
		set(key: string, value: Value): void {
			if (!key) return;
			const savedAt = now();
			memory.set(key, { value, savedAt });
			const storage = browserStorage();
			if (!storage) return;
			try {
				const envelope: StoredEnvelope<Value> = { v: 1, savedAt, value };
				storage.setItem(storageKey(key), JSON.stringify(envelope));
				pruneStorage(storage);
			} catch {
				// Ignore QuotaExceededError or private-mode storage failures; L1 still holds the snapshot.
			}
		},
		delete(key: string): void {
			if (!key) return;
			memory.delete(key);
			const storage = browserStorage();
			if (!storage) return;
			try {
				storage.removeItem(storageKey(key));
			} catch {}
		},
		clear
	};
}

export type InFlightPreload<Value> = {
	start: (key: string, loader: () => Promise<Value>) => Promise<Value>;
	current: (key: string) => Promise<Value> | undefined;
	invalidate: (key?: string) => void;
};

export function createInFlightPreload<Value>(options: { clearOnSignOut?: boolean } = {}): InFlightPreload<Value> {
	const { clearOnSignOut = true } = options;
	const active = new Map<string, Promise<Value>>();

	function invalidate(key?: string): void {
		if (key) active.delete(key);
		else active.clear();
	}

	if (clearOnSignOut) {
		registerSignOutCleanup(() => invalidate());
	}

	return {
		start(key: string, loader: () => Promise<Value>): Promise<Value> {
			if (!key) return loader();
			const existing = active.get(key);
			if (existing) return existing;
			const request = loader();
			active.set(key, request);
			void request.then(
				() => {
					if (active.get(key) === request) active.delete(key);
				},
				() => {
					if (active.get(key) === request) active.delete(key);
				}
			);
			return request;
		},
		current(key: string): Promise<Value> | undefined {
			return key ? active.get(key) : undefined;
		},
		invalidate
	};
}
