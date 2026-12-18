import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

async function outcome(scenario: string): Promise<unknown> {
	return JSON.parse(await runInItsOwnProcess(new URL('./blocked-members-store.fixture.ts', import.meta.url), 'browser', scenario));
}

describe('the blocked people a failed read leaves in place', () => {
	test('a list that does not arrive keeps the people already blocked and says so until a later read arrives', async () => {
		expect(await outcome('failed-load')).toEqual({
			afterFailure: { blocked: ['member-park'], hasLoadFailed: true },
			afterRetry: { blocked: ['member-choi', 'member-park'], hasLoadFailed: false }
		});
	}, ownProcessTimeoutMilliseconds);

	test('another account or company forgets the list at once and reads its own', async () => {
		expect(await outcome('another-account')).toEqual({
			whileReading: { blocked: [], isListed: false, reads: 2 },
			afterReading: ['member-choi']
		});
	}, ownProcessTimeoutMilliseconds);
});

describe('a block or an unblock wins over a list read before it', () => {
	test('a block that lands while an older list is on its way stays, and the list is read again', async () => {
		expect(await outcome('block-during-load')).toEqual({
			afterStaleList: { blocked: ['member-choi'], reads: 2 },
			afterFreshList: ['member-choi']
		});
	}, ownProcessTimeoutMilliseconds);

	test('an unblock that lands while an older list is on its way stays', async () => {
		expect(await outcome('unblock-during-load')).toEqual({ afterStaleList: [], afterFreshList: [] });
	}, ownProcessTimeoutMilliseconds);

	test('a block made for the previous account is not shown to the next one', async () => {
		expect(await outcome('block-across-accounts')).toEqual(['member-choi']);
	}, ownProcessTimeoutMilliseconds);

	test('two blocks made at once both stay', async () => {
		expect(await outcome('two-blocks-at-once')).toEqual(['member-choi', 'member-park']);
	}, ownProcessTimeoutMilliseconds);
});
