import { afterEach, describe, expect, test } from 'bun:test';
import type { Session } from '@supabase/supabase-js';
import { belongsToACompany } from '$lib/company/found-company';
import { forgetSignedInAccount, signedInMember } from '$lib/signed-in-account-memo';

const originalFetch = globalThis.fetch;

function fakeSession(userID: string, accessToken = 'token-1'): Session {
	return {
		access_token: accessToken,
		token_type: 'bearer',
		expires_in: 3600,
		refresh_token: 'refresh-1',
		user: {
			id: userID,
			email: 'sample@example.com',
			app_metadata: {},
			user_metadata: {},
			aud: 'authenticated',
			created_at: '2026-01-01T00:00:00Z'
		}
	};
}

describe('belongsToACompany memo seeding', () => {
	afterEach(() => {
		globalThis.fetch = originalFetch;
		forgetSignedInAccount();
	});

	test('seeds signedInMember when /api/member/me returns full member details', async () => {
		globalThis.fetch = (async () =>
			Response.json({
				member: {
					memberID: 'member-1',
					companyID: 'company-1',
					role: 'admin',
					name: '이샘플',
					companySlug: 'sample-co',
					companyLocale: 'ko',
					hasJustArrived: false
				}
			})) as unknown as typeof fetch;

		const belongs = await belongsToACompany(fakeSession('account-1'));
		expect(belongs).toBe(true);

		let fallbackCalls = 0;
		const member = await signedInMember.of('account-1', async () => {
			fallbackCalls += 1;
			return { memberID: '', companyID: '', role: 'member', name: '', companySlug: '', companyLocale: '' };
		});
		expect(fallbackCalls).toBe(0);
		expect(member).toEqual({
			memberID: 'member-1',
			companyID: 'company-1',
			role: 'admin',
			name: '이샘플',
			companySlug: 'sample-co',
			companyLocale: 'ko'
		});
	});

	test('does not seed partial fixture responses lacking companyID or role', async () => {
		globalThis.fetch = (async () =>
			Response.json({
				member: { memberID: 'member-fixture' }
			})) as unknown as typeof fetch;

		const belongs = await belongsToACompany(fakeSession('account-2'));
		expect(belongs).toBe(true);

		let fallbackCalls = 0;
		const fallbackMember = {
			memberID: 'member-fixture',
			companyID: 'company-fixture',
			role: 'member' as const,
			name: '박예시',
			companySlug: 'example',
			companyLocale: 'en'
		};
		const resolved = await signedInMember.of('account-2', async () => {
			fallbackCalls += 1;
			return fallbackMember;
		});
		expect(fallbackCalls).toBe(1);
		expect(resolved).toEqual(fallbackMember);
	});
});
