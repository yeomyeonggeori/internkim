import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

describe('attachmentSource concurrency throttling', () => {
	test('caps concurrent network opens at 4 while reporting loading for queued attachments and resolving all of them', async () => {
		const outcome = JSON.parse(
			await runInItsOwnProcess(new URL('./attachment-concurrency.fixture.ts', import.meta.url), 'browser')
		);
		expect(outcome.firstWaveActive).toBe(4);
		expect(outcome.peakActive).toBe(4);
		expect(outcome.statusesWhileQueued).toEqual(Array(10).fill('loading'));
		expect(outcome.resolvedCount).toBe(11);
	}, ownProcessTimeoutMilliseconds);
});
