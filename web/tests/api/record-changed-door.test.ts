import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import type { RecordSubject } from '../../src/lib/company-event';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { fallback: reachTheAPI } = await import('../../src/routes/api/v1/[...path]/+server');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `record-changed-door-${Date.now()}`;
const memberEmail = `${slug}-member@example.test`;
const announced: [string, RecordSubject[]][] = [];
const companyCalls = {
	callCompany: async () => ({ status: 503, body: { error: 'server_offline' } }),
	announceRecordChanged: async (companyID: string, subjects: RecordSubject[]) => void announced.push([companyID, subjects])
};

let companyID = '';
let memberSession = '';

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Record Changed Door', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	const memberID = await addMember(client, companyID, memberEmail);
	const { data: member } = await client.auth.admin.createUser({ email: memberEmail, email_confirm: true });
	await client.from('member').update({ user_id: member.user?.id, status: 'active' }).eq('id', memberID);
	memberSession = (await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID)).accessToken;
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

async function invoke(name: string, input: Record<string, unknown>): Promise<{ status: number; body: unknown }> {
	const request = new Request(`https://space.example.test/api/v1/tools/${name}/invoke`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${memberSession}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ input })
	});
	const response = await reachTheAPI({
		request,
		url: new URL(request.url),
		params: { path: `tools/${name}/invoke` },
		platform: { env: { COMPANY_CALLS: companyCalls } }
	} as unknown as Parameters<typeof reachTheAPI>[0]);
	return { status: response.status, body: await response.json() };
}

function addedTaskID(body: unknown): string {
	const result = (body as { result?: { taskID?: unknown; id?: unknown } }).result;
	const taskID = result?.taskID ?? result?.id;
	if (typeof taskID !== 'string') throw new Error(`task_add answered no task: ${JSON.stringify(body)}`);
	return taskID;
}

describe('a tool that writes tasks', () => {
	test('tells the company its tasks changed, and a tool that only reads tells nobody', async () => {
		const added = await invoke('task_add', { title: `${slug} task` });
		expect(added.status).toBe(200);
		expect(announced).toEqual([[companyID, ['task']]]);

		await invoke('task_list', {});
		expect(announced).toHaveLength(1);

		const deleted = await invoke('task_delete', { taskHint: addedTaskID(added.body) });
		expect(deleted.status).toBe(200);
		expect(announced).toEqual([[companyID, ['task']], [companyID, ['task']]]);
	}, networkHookTimeout);
});
