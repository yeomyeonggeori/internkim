import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

async function reportOf(scenario: string): Promise<unknown> {
	return JSON.parse(await runInItsOwnProcess(new URL('./mail-choices-during-first-load.fixture.ts', import.meta.url), 'browser', scenario));
}

describe('what a person does while mail loads for the first time', () => {
	test('the unread filter chosen before the first page arrives stays chosen and finishes loading', async () => {
		expect(await reportOf('unread')).toEqual({
			subjects: ['Unread'],
			isUnreadOnly: true,
			isShowingUnreadOnly: true,
			isLoadingMessages: false
		});
	}, ownProcessTimeoutMilliseconds);

	test('settings typed before the answer that no account is saved are kept', async () => {
		expect(await reportOf('unconfigured-settings')).toEqual({ email: 'typed@example.com', imapPassword: 'typed-secret', hasLoadedAccount: true });
	}, ownProcessTimeoutMilliseconds);

	test('a saved account replaces the blank settings opened before it arrived', async () => {
		expect(await reportOf('configured-settings')).toEqual({ email: 'member@example.com', imapPassword: '', hasLoadedAccount: true });
	}, ownProcessTimeoutMilliseconds);
});
