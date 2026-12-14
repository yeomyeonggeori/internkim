import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

describe('an inbox this device remembers as empty', () => {
	test('counts as loaded only once the inbox answers, so a failed read stays visible', async () => {
		const output = await runInItsOwnProcess(new URL('./remembered-empty-inbox-state.fixture.ts', import.meta.url), 'browser');
		const reported: unknown = JSON.parse(output.trim().split('\n').at(-1) ?? '');
		expect(reported).toEqual({
			hasLoadedRememberedEntry: true,
			hasLoadedBeforeAnswer: false,
			afterFailure: { hasLoaded: false, error: 'the inbox is broken' },
			afterAnswer: { hasLoaded: true, error: '' }
		});
	}, ownProcessTimeoutMilliseconds);
});
