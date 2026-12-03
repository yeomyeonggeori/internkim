import { expect, test } from 'bun:test';
import { MessengerAddresses } from './messenger-address';

test('caches known addresses for a minute and unknown addresses briefly', async () => {
	let now = 0;
	const asked: string[] = [];
	const addresses = new MessengerAddresses(
		async (slug) => {
			asked.push(slug);
			return slug === 'acme' ? 'c1' : null;
		},
		() => now
	);
	expect(await addresses.companyOf('acme')).toBe('c1');
	expect(await addresses.companyOf('acme')).toBe('c1');
	expect(await addresses.companyOf('nobody')).toBeNull();
	expect(await addresses.companyOf('nobody')).toBeNull();
	expect(asked).toEqual(['acme', 'nobody']);

	// Unknown addresses expire after 5 seconds while known addresses remain cached.
	now = 5_001;
	expect(await addresses.companyOf('acme')).toBe('c1');
	expect(await addresses.companyOf('nobody')).toBeNull();
	expect(asked).toEqual(['acme', 'nobody', 'nobody']);

	// Known addresses expire after 60 seconds.
	now = 60_001;
	expect(await addresses.companyOf('acme')).toBe('c1');
	expect(asked).toEqual(['acme', 'nobody', 'nobody', 'acme']);
});

test('bounds remembered entries with expired pruning and LRU eviction', async () => {
	let now = 0;
	const asked: string[] = [];
	const addresses = new MessengerAddresses(
		async (slug) => {
			asked.push(slug);
			return slug.startsWith('known-') ? slug : null;
		},
		() => now,
		2
	);

	expect(await addresses.companyOf('known-a')).toBe('known-a');
	expect(await addresses.companyOf('known-b')).toBe('known-b');
	// Touch known-a so known-b becomes least recently used.
	expect(await addresses.companyOf('known-a')).toBe('known-a');
	// Inserting known-c must evict known-b, keeping known-a cached.
	expect(await addresses.companyOf('known-c')).toBe('known-c');
	expect(await addresses.companyOf('known-a')).toBe('known-a');
	expect(await addresses.companyOf('known-b')).toBe('known-b');
	expect(asked).toEqual(['known-a', 'known-b', 'known-c', 'known-b']);

	// Expired entries are pruned before live ones when capacity is reached.
	asked.length = 0;
	const pruned = new MessengerAddresses(
		async (slug) => {
			asked.push(slug);
			return slug.startsWith('known-') ? slug : null;
		},
		() => now,
		2
	);
	expect(await pruned.companyOf('unknown-1')).toBeNull();
	expect(await pruned.companyOf('known-1')).toBe('known-1');
	now += 5_001; // unknown-1 is now expired, known-1 is still live
	expect(await pruned.companyOf('known-2')).toBe('known-2');
	expect(await pruned.companyOf('known-1')).toBe('known-1');
	expect(asked).toEqual(['unknown-1', 'known-1', 'known-2']);
});

test('deduplicates concurrent lookups for the same slug and retries after failure', async () => {
	let asks = 0;
	let release: (value: string | null) => void = () => undefined;
	const addresses = new MessengerAddresses(async (slug) => {
		asks += 1;
		if (slug === 'flaky' && asks === 1) throw new Error('temporary failure');
		if (slug === 'flaky') return 'c-flaky';
		return new Promise((resolve) => {
			release = resolve;
		});
	});

	await expect(addresses.companyOf('flaky')).rejects.toThrow('temporary failure');
	expect(await addresses.companyOf('flaky')).toBe('c-flaky');
	expect(asks).toBe(2);

	const concurrent = Promise.all([
		addresses.companyOf('acme'),
		addresses.companyOf('acme'),
		addresses.companyOf('acme')
	]);
	release('c1');
	expect(await concurrent).toEqual(['c1', 'c1', 'c1']);
	expect(asks).toBe(3);
});
