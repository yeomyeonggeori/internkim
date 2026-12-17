import { describe, expect, test } from 'bun:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { membersOfCompanyByExternalID as webMembersByExternalID } from '../../../src/lib/server/member-credential';
import { membersOfCompanyByExternalID as sharedMembersByExternalID } from '../../../../supabase/functions/_shared/member-directory.ts';

type Asked = { table: string; columns: string; column: string; value: string };

const memberRows = [
	{ id: 'member-one', messenger: { mattermost: 'U-one', slack: 'S-one' } },
	{ id: 'member-two', messenger: { slack: 'S-two' } },
	{ id: 'member-three', messenger: null },
	{ id: 'member-four', messenger: { mattermost: '' } }
];

function aDirectoryThatAnswers() {
	const asked: Asked[] = [];
	const client = {
		from(table: string) {
			return {
				select: (columns: string) => ({
					eq: (column: string, value: string) => {
						asked.push({ table, columns, column, value });
						return {
							returns: () => Promise.resolve({ data: memberRows, error: null })
						};
					}
				})
			};
		}
	} as unknown as SupabaseClient;
	return { client, asked };
}

describe('the shared member directory stays interchangeable with the web one', () => {
	test('both read the same rows and keep the same external identities', async () => {
		const web = aDirectoryThatAnswers();
		const shared = aDirectoryThatAnswers();

		const webFound = await webMembersByExternalID(web.client, 'company-one', 'mattermost');
		const sharedFound = await sharedMembersByExternalID(shared.client, 'company-one', 'mattermost');

		expect([...sharedFound]).toEqual([...webFound]);
		expect([...webFound]).toEqual([['U-one', 'member-one']]);
		expect(shared.asked).toEqual(web.asked);
	});
});
