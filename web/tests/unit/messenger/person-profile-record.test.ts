import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

describe('person profile live cache', () => {
	test('prefetches for sync lookup by externalID or memberID, refreshes on demand, and clears on scope reset', async () => {
		const outcome = JSON.parse(
			await runInItsOwnProcess(new URL('./person-profile-record.fixture.ts', import.meta.url), 'browser')
		);
		expect(outcome).toEqual({
			beforePrefetch: null,
			byExternalAfterPrefetch: '팀원',
			byMemberAfterPrefetch: '팀원',
			afterRefresh: '리드',
			afterReset: null,
			organizationReads: 2,
			messengerDirectoryReads: 2,
			invalidations: 1,
			updateNotifications: 2
		});
	}, ownProcessTimeoutMilliseconds);
});
