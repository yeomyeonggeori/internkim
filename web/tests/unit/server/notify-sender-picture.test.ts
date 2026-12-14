import { describe, expect, test } from 'bun:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isCompanyFilePath } from '../../../../supabase/functions/_shared/company-file-path.ts';
import { pictureURLOfMember } from '../../../../supabase/functions/_shared/member-directory.ts';

const company = '43000000-0000-0000-0000-0000000000a0';
const kept = `${company}/file/6d0f1c52-5a0e-4a37-9d6b-2f0c1a7e8b34`;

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
		const directory = aDirectoryHolding(`${company}/file/6d0f1c52-5a0e-4a37-9d6b-2f0c1a7e8b34`);
		expect(await pictureURLOfMember(directory.client, 'member-1')).toBe(
			`https://example.com/${company}/file/6d0f1c52-5a0e-4a37-9d6b-2f0c1a7e8b34`
		);
		expect(directory.signed).toEqual([`${company}/file/6d0f1c52-5a0e-4a37-9d6b-2f0c1a7e8b34`]);
	});

	test('is nothing for a sender whose row keeps no picture', async () => {
		const directory = aDirectoryHolding(null);
		expect(await pictureURLOfMember(directory.client, 'member-1')).toBe('');
		expect(directory.signed).toEqual([]);
	});
});

describe('the picture path a company computer names', () => {
	test('is taken for a file of its own company', () => {
		expect(isCompanyFilePath(company, kept)).toBe(true);
	});

	test.each([
		`${company}/file/../person/member/upload/x`,
		`${company}/person/member/upload/6d0f1c52-5a0e-4a37-9d6b-2f0c1a7e8b34`,
		`${company}/file`,
		kept.replace('43000000', '44000000'),
		42
	])('is refused for %p', (path) => {
		expect(isCompanyFilePath(company, path)).toBe(false);
	});
});
