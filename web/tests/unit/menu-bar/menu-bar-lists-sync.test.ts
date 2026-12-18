import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

async function outcome(scenario: string): Promise<unknown> {
	return JSON.parse(await runInItsOwnProcess(new URL('./menu-bar-lists-sync.fixture.ts', import.meta.url), 'browser', scenario));
}

describe('a finished run opened from the Mac menu bar', () => {
	test('leaves the list at once and stays gone when the menu bar asks again', async () => {
		expect(await outcome('open-finished')).toEqual({
			before: ['run-asking', 'run-done'],
			afterOpen: ['run-asking'],
			afterReread: ['run-asking'],
			openedPaths: ['/samplecompany/messenger?channel=conversation-1']
		});
	}, ownProcessTimeoutMilliseconds);

	test('stays gone when the page starts the menu bar lists again', async () => {
		expect(await outcome('open-then-restart')).toEqual({ afterRestart: ['run-asking'], stored: '["run-done"]' });
	}, ownProcessTimeoutMilliseconds);

	test('lands on the answer its events name', async () => {
		expect(await outcome('open-answered')).toEqual({
			markedAtClick: '["run-done"]',
			afterOpen: ['run-asking'],
			openedPaths: ['/samplecompany/messenger?channel=conversation-1&message=answer-1']
		});
	}, ownProcessTimeoutMilliseconds);

	test('lands where the run list points when its events cannot be read', async () => {
		expect(await outcome('open-detail-refused')).toEqual({
			markedAtClick: '["run-done"]',
			afterOpen: ['run-asking'],
			openedPaths: ['/samplecompany/messenger?channel=conversation-1&message=request-1']
		});
	}, ownProcessTimeoutMilliseconds);
});

describe('runs clicked in the Mac menu bar while an earlier one is still reading', () => {
	test('open only the latest click, and still mark the earlier finished one opened', async () => {
		expect(await outcome('open-latest-click')).toEqual({
			openedPaths: ['/samplecompany/messenger?channel=conversation-2'],
			stored: '["run-done"]'
		});
	}, ownProcessTimeoutMilliseconds);

	test('open nothing once the page has stopped the menu bar lists', async () => {
		expect(await outcome('open-then-stop')).toEqual({ openedPaths: [] });
	}, ownProcessTimeoutMilliseconds);
});
