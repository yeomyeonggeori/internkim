import { describe, expect, test } from 'bun:test';
import { redialDelayMilliseconds } from '$lib/host-bridge';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../support/in-its-own-process';

async function outcome(scenario: string) {
	const output = await runInItsOwnProcess(new URL('./host-bridge.fixture.ts', import.meta.url), 'browser', scenario);
	return JSON.parse(output);
}

describe('host-bridge reconnect and keepalive', () => {
	test('applies jitter to reconnect backoff and respects the ceiling', () => {
		expect(redialDelayMilliseconds(1, () => 0)).toBe(500);
		expect(redialDelayMilliseconds(1, () => 1)).toBe(1_500);
		expect(redialDelayMilliseconds(3, () => 0)).toBe(2_000);
		expect(redialDelayMilliseconds(3, () => 1)).toBe(6_000);
		expect(redialDelayMilliseconds(20, () => 0)).toBe(15_000);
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

	test('closes the wire after a minute away, opens it only for a call meanwhile, and catches up on coming back', async () => {
		expect(await outcome('rest-while-looking-away')).toEqual({
			closedAfterAGlance: false,
			closedWhileAway: true,
			socketsWhileAway: 1,
			closedAfterTheCall: true,
			heardWhileAway: [],
			socketsAfterComingBack: 3,
			heardAfterComingBack: ['relay.resumed']
		});
	}, ownProcessTimeoutMilliseconds);

	test('asks the gateway for what came after the last event it heard, and reads again only when the gateway no longer has it', async () => {
		const client = 'wss://gateway.example.com/company/company-1/client';
		expect(await outcome('resume-by-sequence')).toEqual({
			dialled: [client, `${client}?after=6`, `${client}?after=9`],
			heardAfterReplay: ['message.arrived:message-6', 'message.arrived:message-7'],
			heardAfterGap: ['relay.resumed']
		});
	}, ownProcessTimeoutMilliseconds);

	test('knows what the company computer delivers itself, keeps knowing it while the computer is away, and says when it changes', async () => {
		expect(await outcome('deliveries')).toEqual({
			before: false,
			whileConnected: true,
			afterTheComputerLeft: true,
			afterAnOlderComputerCame: false,
			heardChanges: 2
		});
	}, ownProcessTimeoutMilliseconds);

	test('follows who is connected on the wire it opens for them, as a whole list and then as who came and went', async () => {
		expect(await outcome('members')).toEqual({
			dialled: 1,
			heard: [[], ['member-1', 'member-2'], ['member-2', 'member-3'], ['member-1']]
		});
	}, ownProcessTimeoutMilliseconds);

	test('keeps the wire while a browser handoff is listening, away or not', async () => {
		expect(await outcome('handoff-keeps-the-wire')).toEqual({ closedWhileAway: false });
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
