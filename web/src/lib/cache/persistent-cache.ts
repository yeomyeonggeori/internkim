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
	validate?: (stored: unknown) => Value | null;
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

function ownedStorageKeys(storage: Storage, prefix: string): string[] {
	const keys: string[] = [];
	for (let index = 0; index < storage.length; index += 1) {
		const key = storage.key(index);
		if (key?.startsWith(prefix)) keys.push(key);
	}
	return keys;
}

function readSavedAt(storage: Storage, fullKey: string): number {
	try {
		const parsed = JSON.parse(storage.getItem(fullKey) ?? '') as Partial<StoredEnvelope<unknown>>;
		return typeof parsed.savedAt === 'number' ? parsed.savedAt : 0;
	} catch {
		return 0;
	}
}

function pruneExcessStorageEntries(storage: Storage, prefix: string, maxEntries: number): void {
	try {
		const keys = ownedStorageKeys(storage, prefix);
		if (keys.length <= maxEntries) return;
		const ranked = keys
			.map((key) => ({ key, savedAt: readSavedAt(storage, key) }))
			.sort((left, right) => left.savedAt - right.savedAt);
		for (const entry of ranked.slice(0, ranked.length - maxEntries)) {
			storage.removeItem(entry.key);
		}
	} catch {}
}

function removeStoragePrefix(storage: Storage, prefix: string): void {
	try {
		for (const key of ownedStorageKeys(storage, prefix)) {
			storage.removeItem(key);
		}
	} catch {}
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

	const storageKeyOf = (key: string): string => `${storagePrefix}${encodeURIComponent(key)}`;
	const isExpired = (savedAt: number): boolean => ttlMs > 0 && now() - savedAt >= ttlMs;

	function readPersisted(key: string): { value: Value; savedAt: number } | undefined {
		const storage = browserStorage();
		if (!storage) return undefined;
		const fullKey = storageKeyOf(key);
		try {
			const serialized = storage.getItem(fullKey);
			if (!serialized) return undefined;
			const parsed = JSON.parse(serialized) as Partial<StoredEnvelope<unknown>>;
			if (parsed.v !== 1 || typeof parsed.savedAt !== 'number' || isExpired(parsed.savedAt)) {
				storage.removeItem(fullKey);
				return undefined;
			}
			const value = validate ? validate(parsed.value) : (parsed.value as Value);
			if (value === null || value === undefined) {
				storage.removeItem(fullKey);
				return undefined;
			}
			return { value, savedAt: parsed.savedAt };
		} catch {
			try {
				storage.removeItem(fullKey);
			} catch {}
			return undefined;
		}
	}

	function clear(): void {
		memory.clear();
		const storage = browserStorage();
		if (storage) removeStoragePrefix(storage, storagePrefix);
	}

	if (clearOnSignOut) registerSignOutCleanup(clear);

	return {
		get(key: string): Value | undefined {
			if (!key) return undefined;
			const cached = memory.get(key);
			if (cached) {
				if (!isExpired(cached.savedAt)) return cached.value;
				memory.delete(key);
			}
			const restored = readPersisted(key);
			if (!restored) return undefined;
			memory.set(key, restored);
			return restored.value;
		},
		set(key: string, value: Value): void {
			if (!key) return;
			const savedAt = now();
			memory.set(key, { value, savedAt });
			const storage = browserStorage();
			if (!storage) return;
			try {
				const envelope: StoredEnvelope<Value> = { v: 1, savedAt, value };
				storage.setItem(storageKeyOf(key), JSON.stringify(envelope));
				pruneExcessStorageEntries(storage, storagePrefix, maxEntries);
			} catch {}
		},
		delete(key: string): void {
			if (!key) return;
			memory.delete(key);
			const storage = browserStorage();
			if (!storage) return;
			try {
				storage.removeItem(storageKeyOf(key));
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

	if (clearOnSignOut) registerSignOutCleanup(() => invalidate());

	return {
		start(key: string, loader: () => Promise<Value>): Promise<Value> {
			if (!key) return loader();
			const existing = active.get(key);
			if (existing) return existing;
			const request = loader();
			active.set(key, request);
			const release = () => {
				if (active.get(key) === request) active.delete(key);
			};
			void request.then(release, release);
			return request;
		},
		current(key: string): Promise<Value> | undefined {
			return key ? active.get(key) : undefined;
		},
		invalidate
	};
}
