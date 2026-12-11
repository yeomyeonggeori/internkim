import { describe, expect, test } from 'bun:test';
import { leaseClaimOfRecord } from '../../../src/lib/server/box';

describe('the answer to a box asking for the company', () => {
	test('reads not_a_follower from a record whose boxes have no role', () => {
		expect(leaseClaimOfRecord({ outcome: 'not_a_follower', epoch: null })).toEqual({ outcome: 'not_a_follower', epoch: null });
	});

	test('reads not_a_standby from a record that still names box roles as not_a_follower', () => {
		expect(leaseClaimOfRecord({ outcome: 'not_a_standby', epoch: null })).toEqual({ outcome: 'not_a_follower', epoch: null });
	});

	test('refuses an outcome neither record answers', () => {
		expect(() => leaseClaimOfRecord({ outcome: 'not_a_box', epoch: null })).toThrow();
	});
});
