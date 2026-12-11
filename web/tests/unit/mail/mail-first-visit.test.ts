import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

describe('opening mail for the first time', () => {
	test('lists the inbox while the mailbox counts are still loading and reads each body once', async () => {
		const output = await runInItsOwnProcess(new URL('./mail-first-visit.fixture.ts', import.meta.url), 'browser');
		expect(JSON.parse(output)).toEqual({
			startedBeforeAccount: ['mail_message_list'],
			visible: ['Message 1', 'Message 2'],
			isLoading: false,
			isLoadingMessages: false,
			messageLists: 1,
			reads: ['1', '2'],
			selectedBody: 'Body 1'
		});
	}, ownProcessTimeoutMilliseconds);
});
