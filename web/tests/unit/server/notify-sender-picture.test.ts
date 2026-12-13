import { describe, expect, test } from 'bun:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isCompanySharedPath } from '../../../../supabase/functions/_shared/company-shared-path.ts';
import { pictureURLOfMember } from '../../../../supabase/functions/_shared/member-directory.ts';

const company = '43000000-0000-0000-0000-0000000000a0';
const kept = `${company}/shared/sender-picture/digest.png`;

function aDirectoryHolding(profileImage: string | null) {
	const signed: string[] = [];
	const client = {
		from: () => ({
			select: () => ({
				eq: () => ({ maybeSingle: () => Promise.resolve({ data: { profile_image: profileImage }, error: null }) })
			})
		}),
		storage: {
			from: () => ({
				createSignedUrl: (path: string) => {
					signed.push(path);
					return Promise.resolve({ data: { signedUrl: `https://example.com/${path}` }, error: null });
				}
			})
		}
	} as unknown as SupabaseClient;
	return { client, signed };
}

describe('the picture a message notification shows', () => {
	test('is the picture kept on the sender\'s member row', async () => {
		const directory = aDirectoryHolding(`${company}/shared/member/digest.png`);
		expect(await pictureURLOfMember(directory.client, 'member-1')).toBe(
			`https://example.com/${company}/shared/member/digest.png`
		);
		expect(directory.signed).toEqual([`${company}/shared/member/digest.png`]);
	});

	test('is nothing for a sender whose row keeps no picture', async () => {
		const directory = aDirectoryHolding(null);
		expect(await pictureURLOfMember(directory.client, 'member-1')).toBe('');
		expect(directory.signed).toEqual([]);
	});
});

describe('isCompanySharedPath', () => {
	test('refuses a path that climbs out of the shared scope', () => {
		expect(isCompanySharedPath(company, `${company}/shared/../private/x.png`)).toBe(false);
		expect(isCompanySharedPath(company, `${company}/private/member/x.png`)).toBe(false);
		expect(isCompanySharedPath(company, `${company}/shared`)).toBe(false);
		expect(isCompanySharedPath(company, 42)).toBe(false);
	});

	test('takes a path under the company\'s shared scope', () => {
		expect(isCompanySharedPath(company, kept)).toBe(true);
	});
});
