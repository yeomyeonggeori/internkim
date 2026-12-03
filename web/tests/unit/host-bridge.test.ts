import { describe, expect, test } from 'bun:test';
import { redialDelayMilliseconds } from '$lib/host-bridge';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../support/in-its-own-process';

async function outcome(scenario: string) {
	const output = await runInItsOwnProcess(new URL('./host-bridge.fixture.ts', import.meta.url), 'browser', scenario);
	return JSON.parse(output);
}

describe('host-bridge reconnect and keepalive', () => {
	test('applies jitter to reconnect backoff and respects the ceiling', () => {
		expect(redialDelayMilliseconds(1, () => 0)).toBe(750);
		expect(redialDelayMilliseconds(1, () => 1)).toBe(1_000);
		expect(redialDelayMilliseconds(3, () => 0)).toBe(3_000);
		expect(redialDelayMilliseconds(3, () => 1)).toBe(4_000);
		expect(redialDelayMilliseconds(20, () => 0)).toBe(22_500);
		expect(redialDelayMilliseconds(20, () => 1)).toBe(30_000);
	});

	test('avoids redundant getSession and member lookups once the wire is open', async () => {
		expect(await outcome('session-dedup')).toEqual({
			sessionsDeltaOnHotCall: 1,
			membersDeltaOnHotCall: 0
		});
	}, ownProcessTimeoutMilliseconds);

	test('immediately redials when coming online or returning to a visible tab', async () => {
		expect(await outcome('resume-redial')).toEqual({
			countAfterDrop: 1,
			countAfterOnline: 2,
			countWhileHidden: 2,
			countAfterVisible: 3
		});
	}, ownProcessTimeoutMilliseconds);

	test('pings on the keepalive interval, stays open on pong, and drops silent sockets', async () => {
		expect(await outcome('keepalive')).toEqual({
			pingsAfterFirstInterval: 1,
			closedAfterPong: false,
			pingsAfterSecondInterval: 2,
			closedAfterSilence: true
		});
	}, ownProcessTimeoutMilliseconds);
});
