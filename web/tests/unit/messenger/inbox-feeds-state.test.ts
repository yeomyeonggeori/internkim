import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

describe('the inbox read as everything and as unread', () => {
	test('asks the server for unread only, continues that list by its own cursor, and offers a failed page again', async () => {
		const output = await runInItsOwnProcess(new URL('./inbox-feeds-state.fixture.ts', import.meta.url), 'browser');
		const reported: unknown = JSON.parse(output.trim().split('\n').at(-1) ?? '');
		expect(reported).toEqual({
			asked: [
				{ isUnreadOnly: false },
				{ isUnreadOnly: true },
				{ until: '2026-10-06T02:58:00Z', isUnreadOnly: true },
				{ until: '2026-10-06T02:58:00Z', isUnreadOnly: true }
			],
			everything: ['newest-read', 'newest-unread'],
			unreadFirstPage: ['newest-unread'],
			afterFailure: { hasOlderFailed: true, hasMoreBefore: true },
			afterRetry: { unread: ['newest-unread', 'old-unread'], hasOlderFailed: false, hasMoreBefore: false }
		});
	}, ownProcessTimeoutMilliseconds);
});
