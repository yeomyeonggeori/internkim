import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord } = await import('../../src/lib/server/public-api/record');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `plugins-${Date.now()}`;
const now = new Date('2026-12-25T00:00:00.000Z');
const firstCommit = '0123456789abcdef0123456789abcdef01234567';
const secondCommit = '89abcdef0123456789abcdef0123456789abcdef';

type ToolAnswer = { status: number; body: unknown };
type Caller = { client: ReturnType<typeof asMember>; memberID: string };

const companyIDs: string[] = [];
let administrator: Caller;
let colleague: Caller;
let elsewhere: Caller;

async function signedInMember(memberID: string, email: string): Promise<Caller> {
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user?.id, status: 'active' }).eq('id', memberID);
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return { client: asMember({ projectURL, publishableKey }, session.accessToken), memberID };
}

async function companyAdministeredBy(companySlug: string): Promise<{ companyID: string; administrator: Caller }> {
	const email = `${companySlug}-admin@example.test`;
	const provisioned = await provisionCompany(
		client,
		{ name: 'Plugin Test', slug: companySlug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		email
	);
	companyIDs.push(provisioned.companyID);
	return { companyID: provisioned.companyID, administrator: await signedInMember(provisioned.adminMemberID, email) };
}

beforeAll(async () => {
	const home = await companyAdministeredBy(slug);
	administrator = home.administrator;
	colleague = await signedInMember(await addMember(client, home.companyID, `${slug}-colleague@example.test`), `${slug}-colleague@example.test`);
	elsewhere = (await companyAdministeredBy(`${slug}-elsewhere`)).administrator;
}, networkHookTimeout);

afterAll(async () => {
	for (const companyID of companyIDs) {
		const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
		await client.from('company').delete().eq('id', companyID);
		for (const member of members ?? []) {
			if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
		}
	}
}, networkHookTimeout);

async function call(caller: Caller, name: string, input: Record<string, unknown> = {}): Promise<ToolAnswer> {
	return heldToTheContract(
		name,
		await runToolOverTheRecord(caller.client, client, caller.memberID, name, input, now, leavesTaskLabelsUndecided, [])
	);
}

async function asAdmin(name: string, input: Record<string, unknown> = {}): Promise<ToolAnswer> {
	return call(administrator, name, input);
}

function resultOf(answer: ToolAnswer): Record<string, unknown> {
	return (answer.body as { result: Record<string, unknown> }).result;
}

function pluginNamesOf(answer: ToolAnswer): unknown[] {
	return (resultOf(answer).plugins as Record<string, unknown>[]).map((plugin) => plugin.name);
}

function sampleCalendar(commit: string): Record<string, unknown> {
	return {
		name: 'sample-calendar',
		version: '1.0.0',
		repository: 'https://example.com/plugins.git',
		commit,
		path: 'plugins/sample-calendar',
		servers: [
			{
				name: 'samplecalendar',
				url: 'https://calendar.example.com/mcp',
				scopes: ['calendar.events'],
				authorizationParameters: [{ name: 'access_type', value: 'offline' }],
				authorization: {
					issuer: 'https://accounts.example.com',
					authorizationEndpoint: 'https://accounts.example.com/authorize',
					tokenEndpoint: 'https://accounts.example.com/token',
					clientSource: 'entered'
				}
			}
		],
		acceptedTools: [
			{
				server: 'samplecalendar',
				tool: 'create_event',
				descriptorJSON: JSON.stringify({ name: 'samplecalendar__create_event' }),
				originalInputSchemaJSON: JSON.stringify({ type: 'object', $defs: {} }),
				forcedApproval: false
			}
		],
		skills: ['schedule-a-meeting']
	};
}

describe('installed plugins', () => {
	test('are installed and deleted only by an administrator', async () => {
		const refusedInstall = await call(colleague, 'plugin_set', sampleCalendar(firstCommit));
		expect(refusedInstall.status).toBe(403);
		const { count } = await client.from('company_plugin').select('id', { count: 'exact', head: true }).eq('company_id', companyIDs[0]);
		expect(count).toBe(0);
	});

	test('are installed, read by every member, moved to another commit and deleted', async () => {
		const installed = await asAdmin('plugin_set', sampleCalendar(firstCommit));
		expect(installed.status).toBe(200);
		expect(resultOf(installed)).toMatchObject({
			name: 'sample-calendar',
			commit: firstCommit,
			path: 'plugins/sample-calendar',
			acceptedTools: [{ server: 'samplecalendar', tool: 'create_event', forcedApproval: false }],
			installedBy: administrator.memberID
		});
		const { data: kept } = await client.from('company_plugin').select('servers, accepted_tools').eq('id', String(resultOf(installed).pluginID)).single();
		expect(kept?.servers).toMatchObject([{ name: 'samplecalendar', authorizationParameters: [{ name: 'access_type', value: 'offline' }] }]);
		expect(kept?.accepted_tools).toEqual([{
			server: 'samplecalendar',
			tool: 'create_event',
			descriptor: { name: 'samplecalendar__create_event' },
			originalInputSchema: { type: 'object', $defs: {} },
			forcedApproval: false
		}]);

		expect(pluginNamesOf(await call(colleague, 'plugin_list'))).toEqual(['sample-calendar']);
		expect(pluginNamesOf(await call(elsewhere, 'plugin_list'))).toEqual([]);

		const moved = await asAdmin('plugin_set', sampleCalendar(secondCommit));
		expect(resultOf(moved)).toMatchObject({ pluginID: resultOf(installed).pluginID, commit: secondCommit });

		const refusedDelete = await call(colleague, 'plugin_delete', { pluginHint: 'sample-calendar' });
		expect(refusedDelete.status).toBe(403);
		const notHere = await call(elsewhere, 'plugin_delete', { pluginHint: 'sample-calendar' });
		expect((notHere.body as { errorCode?: string }).errorCode).toBe('company_plugin_not_found');

		const deleted = await asAdmin('plugin_delete', { pluginHint: 'sample-calendar' });
		expect(resultOf(deleted).pluginID).toBe(resultOf(installed).pluginID);
		expect(resultOf(await asAdmin('plugin_list')).count).toBe(0);
	});

	test('answer one server, with each accepted tool and its descriptor, to any member of the company', async () => {
		const installed = await asAdmin('plugin_set', sampleCalendar(firstCommit));
		expect(installed.status).toBe(200);

		const read = await asAdmin('plugin_server_get', { server: 'samplecalendar' });
		const readByColleague = await call(colleague, 'plugin_server_get', { server: 'samplecalendar' });

		expect(read.status).toBe(200);
		expect(readByColleague.body).toEqual(read.body);
		expect(resultOf(read)).toEqual({
			plugin: 'sample-calendar',
			server: {
				name: 'samplecalendar',
				url: 'https://calendar.example.com/mcp',
				scopes: ['calendar.events'],
				authorizationParameters: [{ name: 'access_type', value: 'offline' }],
				authorization: {
					issuer: 'https://accounts.example.com',
					authorizationEndpoint: 'https://accounts.example.com/authorize',
					tokenEndpoint: 'https://accounts.example.com/token',
					clientSource: 'entered'
				}
			},
			acceptedTools: [{ tool: 'create_event', descriptorJSON: JSON.stringify({ name: 'samplecalendar__create_event' }), forcedApproval: false }]
		});
		expect((await call(colleague, 'plugin_server_get', { server: 'samplecalendr' })).status).toBe(404);
		expect((await call(elsewhere, 'plugin_server_get', { server: 'samplecalendar' })).status).toBe(404);
		expect((await asAdmin('plugin_delete', { pluginHint: 'sample-calendar' })).status).toBe(200);
	});

	test('refuse a tool from a server the plugin does not list, a descriptor that is no object, and a short commit', async () => {
		const plugin = sampleCalendar(firstCommit);
		const [accepted] = plugin.acceptedTools as Record<string, unknown>[];
		const strayTool = await asAdmin('plugin_set', { ...plugin, acceptedTools: [{ ...accepted, server: 'elsewhere' }] });
		const unreadableDescriptor = await asAdmin('plugin_set', { ...plugin, acceptedTools: [{ ...accepted, descriptorJSON: '[1, 2]' }] });
		const shortCommit = await asAdmin('plugin_set', { ...plugin, commit: 'abc1234' });

		expect(strayTool.status).toBe(400);
		expect(unreadableDescriptor.status).toBe(400);
		expect(shortCommit.status).toBe(422);
		expect(resultOf(await asAdmin('plugin_list')).count).toBe(0);
	});
});
