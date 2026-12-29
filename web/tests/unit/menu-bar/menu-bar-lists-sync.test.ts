import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

async function outcome(scenario: string): Promise<unknown> {
	return JSON.parse(await runInItsOwnProcess(new URL('./menu-bar-lists-sync.fixture.ts', import.meta.url), 'browser', scenario));
}

describe('a finished run opened from the Mac menu bar', () => {
	test('stays in the list for its day after it is opened', async () => {
		expect(await outcome('open-finished')).toEqual({
			before: ['run-asking', 'run-done'],
			afterOpen: ['run-asking', 'run-done'],
			afterReread: ['run-asking', 'run-done'],
			openedPaths: ['/samplecompany/messenger?channel=conversation-1']
		});
	}, ownProcessTimeoutMilliseconds);

	test('lands on the answer its events name', async () => {
		expect(await outcome('open-answered')).toEqual({
			afterOpen: ['run-asking', 'run-done'],
			openedPaths: ['/samplecompany/messenger?channel=conversation-1&message=answer-1']
		});
	}, ownProcessTimeoutMilliseconds);

	test('lands where the run list points when its events cannot be read', async () => {
		expect(await outcome('open-detail-refused')).toEqual({
			afterOpen: ['run-asking', 'run-done'],
			openedPaths: ['/samplecompany/messenger?channel=conversation-1&message=request-1']
		});
	}, ownProcessTimeoutMilliseconds);

	test('lands on the assistant session for a run in the agent direct message', async () => {
		expect(await outcome('open-assistant-session')).toEqual({
			openedPaths: ['/samplecompany/assistant?session=session-root-1']
		});
	}, ownProcessTimeoutMilliseconds);
});

describe('runs clicked in the Mac menu bar while an earlier one is still reading', () => {
	test('open only the latest click', async () => {
		expect(await outcome('open-latest-click')).toEqual({ openedPaths: ['/samplecompany/messenger?channel=conversation-2'] });
	}, ownProcessTimeoutMilliseconds);

	test('open nothing once the page has stopped the menu bar lists', async () => {
		expect(await outcome('open-then-stop')).toEqual({ openedPaths: [] });
	}, ownProcessTimeoutMilliseconds);
});

describe('a working run stopped from the Mac menu bar', () => {
	test('is the only one offered a stop, and leaves the list once stopped', async () => {
		expect(await outcome('stop-working')).toEqual({
			before: ['run-working', 'run-asking', 'run-done'],
			stoppable: ['run-working'],
			stoppedRunIDs: ['run-working'],
			after: ['run-asking', 'run-done']
		});
	}, ownProcessTimeoutMilliseconds);
});
