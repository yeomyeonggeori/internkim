import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

describe('channel hover/focus intent prefetch', () => {
	test('debounces, cancels on leave, skips active channel, deduplicates fresh hits, and resets on cache reset', async () => {
		const outcome = JSON.parse(
			await runInItsOwnProcess(new URL('./channel-intent-prefetch.fixture.ts', import.meta.url), 'browser')
		);
		expect(outcome).toEqual({
			fetchedBeforeReset: ['ch-warm'],
			fetchedAfterReset: ['ch-warm', 'ch-warm'],
			cachedChannels: ['ch-warm', 'ch-race'],
			cachedReader: 'member:me',
			forceRace: {
				samePromise: false,
				forcedResult: true,
				staleResult: false,
				cachedRaceIDs: ['msg-post-delivery']
			}
		});
	}, ownProcessTimeoutMilliseconds);
});
