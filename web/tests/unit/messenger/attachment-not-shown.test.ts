import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

describe('a messenger picture this device could not show', () => {
	test('is opened again once by itself, then keeps its address and waits for a tap to try again', async () => {
		const outcome = JSON.parse(await runInItsOwnProcess(new URL('./attachment-not-shown.fixture.ts', import.meta.url), 'browser'));
		expect(outcome).toEqual({
			first: { status: 'ready', openable: 'opened-1', notShown: false },
			whileOpeningAgain: { status: 'loading', openable: '', notShown: false },
			afterFirstFailure: { status: 'ready', openable: 'opened-2', notShown: false },
			afterSecondFailure: { status: 'ready', openable: 'opened-2', notShown: true },
			afterTap: { status: 'ready', openable: 'opened-3', notShown: false },
			openings: 3
		});
	}, ownProcessTimeoutMilliseconds);
});
