import { expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

test('the Buzz relay is let go after a minute away and followed again, with the latest channels, on coming back', async () => {
	const output = await runInItsOwnProcess(new URL('./buzz-arrivals-away.fixture.ts', import.meta.url), 'browser');
	expect(JSON.parse(output)).toEqual({
		closedAfterAGlance: false,
		closedWhileAway: true,
		relaysWhileAway: 1,
		relaysAfterComingBack: 2,
		channelsFollowedAfterComingBack: ['channel-1', 'channel-2']
	});
}, ownProcessTimeoutMilliseconds);
