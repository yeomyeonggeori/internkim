import { describe, expect, test } from 'bun:test';
import { confirmStillHolding, keepHostSession, letGoUnlessStillHolding, NoLongerHolds, type HoldingAnswer, type HostSession } from './host-session';

function sessionFor(credential: string, expiresAt: number): HostSession {
	return { companyID: 'company', accessToken: `session-of-${credential}`, expiresAt };
}

describe('keepHostSession', () => {
	test('keeps the session while its credential is unchanged and far from expiring', async () => {
		const exchanged: string[] = [];
		const keeper = await keepHostSession({
			credential: async () => 'box-a',
			exchange: async (credential) => {
				exchanged.push(credential);
				return sessionFor(credential, 10_000);
			},
			nowSeconds: () => 1_000
		});

		expect(await keeper.keepFresh()).toBe(false);
		expect(exchanged).toEqual(['box-a']);
	});

	test('asks again for the credential the box was given in place of the one it started with', async () => {
		let kept = 'box-a';
		const keeper = await keepHostSession({
			credential: async () => kept,
			exchange: async (credential) => sessionFor(credential, 10_000),
			nowSeconds: () => 1_000
		});

		kept = 'box-b';

		expect(await keeper.keepFresh()).toBe(true);
		expect(keeper.current().accessToken).toBe('session-of-box-b');
	});

	test('asks again when the session is about to expire', async () => {
		const keeper = await keepHostSession({
			credential: async () => 'box-a',
			exchange: async (credential) => sessionFor(credential, 1_200),
			nowSeconds: () => 1_000
		});

		expect(await keeper.keepFresh()).toBe(true);
	});
});

describe('confirmStillHolding', () => {
	test('passes while the record answers that this computer holds its company', async () => {
		await confirmStillHolding(async () => ({ data: true, error: null, status: 200 }));
	});

	test('a computer whose company another box holds no longer holds it', async () => {
		await expect(confirmStillHolding(async () => ({ data: false, error: null, status: 200 }))).rejects.toBeInstanceOf(NoLongerHolds);
	});

	test('a computer its company let go no longer holds it', async () => {
		await expect(confirmStillHolding(async () => ({ data: null, error: null, status: 200 }))).rejects.toBeInstanceOf(NoLongerHolds);
	});

	test('a refused session no longer holds it', async () => {
		await expect(confirmStillHolding(async () => ({ data: null, error: { message: 'JWT expired' }, status: 401 }))).rejects.toBeInstanceOf(NoLongerHolds);
	});

	test('a record that cannot be reached says nothing about holding', async () => {
		const unreachable = confirmStillHolding(async () => ({ data: null, error: { message: 'fetch failed' }, status: 0 }));
		await expect(unreachable).rejects.toThrow('fetch failed');
		await expect(unreachable).rejects.not.toBeInstanceOf(NoLongerHolds);
	});
});

describe('letGoUnlessStillHolding', () => {
	async function reasonsLetGoAfter(answer: () => Promise<HoldingAnswer>): Promise<string[]> {
		const reasons: string[] = [];
		await letGoUnlessStillHolding(answer, (reason) => reasons.push(reason));
		return reasons;
	}

	test('keeps holding when the record cannot be reached', async () => {
		const unreachable = async () => ({ data: null, error: { message: 'TypeError: Unable to connect' }, status: 0 });
		expect(await reasonsLetGoAfter(unreachable)).toEqual([]);
	});

	test('keeps holding when asking the record throws', async () => {
		const failing = async (): Promise<HoldingAnswer> => {
			throw new TypeError('Unable to connect');
		};
		expect(await reasonsLetGoAfter(failing)).toEqual([]);
	});

	test('lets go once the record refuses the session', async () => {
		const refused = async () => ({ data: null, error: { message: 'JWT expired' }, status: 401 });
		expect(await reasonsLetGoAfter(refused)).toHaveLength(1);
	});

	test('lets go once the record answers that another box holds the company', async () => {
		const following = async () => ({ data: false, error: null, status: 200 });
		expect(await reasonsLetGoAfter(following)).toHaveLength(1);
	});
});
