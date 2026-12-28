import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { asMember, controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { localDatabaseURL } from '../../../supabase/scripts/local-database-url';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

const client = controlPlane({ projectURL, serviceRoleKey });
const database = new SQL(localDatabaseURL, { max: 1 });
const stamp = Date.now();
const slugs = ['one', 'other'].map((name) => `agent-store-${name}-${stamp}`);
const logins: string[] = [];

async function companyWithAComputer(slug: string): Promise<string> {
	const company = await provisionCompany(
		client,
		{ name: slug, slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	return (await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, company.companyID)).session.accessToken;
}

async function openWith(login: string) {
	return await asMember({ projectURL, publishableKey }, login).rpc('open_agent_store');
}

async function inTheStoreAs<Answer>(login: string, ask: (store: SQL) => Promise<Answer>): Promise<Answer> {
	return await database.begin(async (store) => {
		await store`set local role agent_store_writer`;
		await store`select set_config('agent_store.login', ${login}, true)`;
		return await ask(store);
	});
}

beforeAll(async () => {
	for (const slug of slugs) logins.push(await companyWithAComputer(slug));
});

afterAll(async () => {
	await client.from('company').delete().in('slug', slugs);
	await database.close();
});

describe('the agent store', () => {
	test('is opened with the session a company computer already holds, and then holds only its rows', async () => {
		for (const [index, login] of logins.entries()) {
			const { data, error } = await openWith(login);
			expect(error).toBeNull();
			expect(new Date(data).getTime()).toBeGreaterThan(Date.now());
			await inTheStoreAs(login, (store) => store`
				insert into agent_store.person (person_id, display_name, created_at, updated_at)
				values (${slugs[index]}, '이샘플', now(), now())`);
		}
		for (const [index, login] of logins.entries()) {
			const people = await inTheStoreAs(login, (store) => store`select person_id from agent_store.person`);
			expect(people.map((person: { person_id: string }) => person.person_id)).toEqual([slugs[index]]);
		}
	});

	test('refuses a login the API never verified', async () => {
		const [header, payload] = logins[0].split('.');
		const forged = `${header}.${payload}.${'A'.repeat(86)}`;
		expect((await openWith(forged)).error).not.toBeNull();
		expect(inTheStoreAs(forged, (store) => store`select 1 from agent_store.person`)).rejects.toThrow('was not opened with this login');
	});
});
