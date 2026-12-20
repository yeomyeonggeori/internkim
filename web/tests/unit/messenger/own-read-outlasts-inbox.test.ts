import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

describe('an inbox answer asked before this device read a message', () => {
	test('leaves the message read and asks the inbox again once the read is written', async () => {
		const output = await runInItsOwnProcess(new URL('./own-read-outlasts-inbox.fixture.ts', import.meta.url), 'browser');
		const reported: unknown = JSON.parse(output.trim().split('\n').at(-1) ?? '');
		expect(reported).toEqual({ writtenReads: 1, afterStaleAnswer: [false], askedInboxes: 3, afterAskingAgain: [false] });
	}, ownProcessTimeoutMilliseconds);
});
