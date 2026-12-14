import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

async function visit(scenario: 'first' | 'recovers' | 'kept' | 'moves') {
	return JSON.parse(await runInItsOwnProcess(new URL('./person-picture-store.fixture.ts', import.meta.url), 'script', scenario));
}

const shown = 'blob:4';
const keptOnTheDevice = 'blob:9';
const agentPicture = '/agent-avatar.webp';

describe('the pictures of people', () => {
	test('come from one read of the record, whichever way a screen names the person', async () => {
		const first = await visit('first');

		expect(first.after).toMatchObject({ byMember: shown, byEmail: shown, byAccount: shown, withoutPicture: '', agent: agentPicture });
		expect(first.directoryReads).toBe(1);
		expect(first.signedPaths).toEqual([['company-1/file/one']]);
		expect(first.fileReads).toBe(1);
	}, ownProcessTimeoutMilliseconds);

	test('are never drawn from an address an earlier release kept, whose copy may be gone', async () => {
		const recovers = await visit('recovers');

		expect(recovers.after.byAccount).toBe('');
		expect(recovers.later.byAccount).toBe(shown);
	}, ownProcessTimeoutMilliseconds);

	test('are awaited until the record answers, so no stand-in is drawn first', async () => {
		const first = await visit('first');

		expect(first.before).toMatchObject({ byMember: '', isAwaited: true, isAwaitedWithoutPicture: true });
		expect(first.after).toMatchObject({ isAwaited: false, isAwaitedWithoutPicture: false });
	}, ownProcessTimeoutMilliseconds);

	test('arrive by themselves after a read that failed, with no screen opened again', async () => {
		const recovers = await visit('recovers');

		expect(recovers.after).toMatchObject({ byMember: '', isAwaited: false });
		expect(recovers.later.byMember).toBe(shown);
	}, ownProcessTimeoutMilliseconds);

	test('kept on the device are shown while the record cannot be reached', async () => {
		const kept = await visit('kept');

		expect(kept.after).toMatchObject({ byMember: keptOnTheDevice, byAccount: keptOnTheDevice, agent: agentPicture });
		expect(kept.fileReads).toBe(0);
	}, ownProcessTimeoutMilliseconds);

	test('are forgotten when another account signs in', async () => {
		const moves = await visit('moves');

		expect(moves.later.byMember).toBe(shown);
		expect(moves.afterReset).toMatchObject({ byMember: '', agent: '', isAwaited: true });
	}, ownProcessTimeoutMilliseconds);
});