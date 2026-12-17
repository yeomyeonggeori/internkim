import { expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../support/in-its-own-process';

test('the company channel is left after a minute away, joined again on coming back, and its listeners catch up once', async () => {
	const output = await runInItsOwnProcess(new URL('./company-channel-away.fixture.ts', import.meta.url), 'browser');
	expect(JSON.parse(output)).toEqual({
		heardOnJoining: 0,
		removedWhileAway: true,
		channelsWhileAway: 1,
		channelsAfterComingBack: 2,
		heardAfterComingBack: 1
	});
}, ownProcessTimeoutMilliseconds);
