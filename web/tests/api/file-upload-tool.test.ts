import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { fullPublicAPIPermission } from '../../src/lib/public-api-permission';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { toolCalledByMember } = await import('../../src/lib/server/public-api/tool-call');
const { assetBucket, uploadFolder } = await import('../../src/lib/file-store/address');

type CallingMember = Parameters<typeof toolCalledByMember>[1];
type Upload = { fileName: string; uploadURL: string; headers: { name: string; value: string }[]; attachment: string };

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `file-upload-${Date.now()}`;
const uploaded: string[] = [];

let companyID = '';
let sample: CallingMember;
let colleague: CallingMember;

async function memberCallingWithAClient(name: string): Promise<CallingMember> {
	const email = `${slug}-${name}@example.test`;
	const memberID = await addMember(client, companyID, email);
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user!.id, status: 'active' }).eq('id', memberID);
	const { accessToken } = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return {
		accessToken,
		caller: asMember({ projectURL, publishableKey }, accessToken),
		record: client,
		memberID,
		companyID,
		email,
		permission: fullPublicAPIPermission,
		tokenName: 'laptop',
		isConnectedClient: true,
		connectionID: null,
		isAgentSession: false,
		recordChanged: new Set()
	};
}

function calledBy(member: CallingMember, name: string, input: Record<string, unknown>) {
	return toolCalledByMember({ environment: {}, appAddress: 'https://example.test' }, member, name, { input });
}

function asSample(name: string, input: Record<string, unknown>) {
	return calledBy(sample, name, input);
}

async function placesFor(fileNames: string[]): Promise<Upload[]> {
	const answered = heldToTheContract('file_upload', await asSample('file_upload', { fileNames }));
	expect(answered.status).toBe(200);
	const { uploads } = (answered.body as { result: { uploads: Upload[] } }).result;
	uploaded.push(...uploads.map((upload) => upload.attachment));
	return uploads;
}

function putInto({ uploadURL, headers }: Upload, body: string, contentType: string): Promise<Response> {
	const carried = Object.fromEntries(headers.map(({ name, value }) => [name, value]));
	return fetch(uploadURL, { method: 'PUT', headers: { ...carried, 'content-type': contentType }, body });
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'File Upload Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	sample = await memberCallingWithAClient('sample');
	colleague = await memberCallingWithAClient('colleague');
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	await client.storage.from(assetBucket).remove(uploaded);
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

describe('file_upload', () => {
	test('gives each file a place of its own that keeps the bytes, the type and the name', async () => {
		const places = await placesFor(['Sample[wght].ttf', '/Users/sample/보고서 최종.pdf']);

		expect(places.map((place) => place.fileName)).toEqual(['Sample[wght].ttf', '보고서 최종.pdf']);
		for (const place of places) {
			expect(place.attachment).toStartWith(`${uploadFolder(companyID, sample.memberID)}/`);
			expect((await putInto(place, place.fileName, 'font/ttf')).status).toBe(200);
			const kept = await sample.caller.storage.from(assetBucket).info(place.attachment);
			expect(kept.data).toMatchObject({ contentType: 'font/ttf', metadata: { filename: place.fileName } });
			const read = await sample.caller.storage.from(assetBucket).download(place.attachment);
			expect(await read.data?.text()).toBe(place.fileName);
		}
	}, networkHookTimeout);

	test('takes the bytes of one place once', async () => {
		const [place] = await placesFor(['once.txt']);
		expect((await putInto(place, 'first', 'text/plain')).status).toBe(200);
		expect((await putInto(place, 'second', 'text/plain')).ok).toBe(false);
	}, networkHookTimeout);

	test('refuses a name that is a folder', async () => {
		expect((await asSample('file_upload', { fileNames: ['/Users/sample/'] })).status).toBe(400);
	}, networkHookTimeout);
});

describe('an uploaded file named in attachments', () => {
	const columns = { name: '회사' };

	test('is read by a tool the record answers', async () => {
		const [place] = await placesFor(['organizations.csv']);
		await putInto(place, '회사\n예시상사\n견본물산\n', 'text/csv');

		const imported = await asSample('crm_record_import', { kind: 'organization', attachments: [place.attachment], columns });

		expect(imported.status).toBe(200);
		expect(imported.body).toMatchObject({ result: { created: 2 } });
	}, networkHookTimeout);

	test('is refused to a colleague, and says what to do when nothing was put there', async () => {
		const [place] = await placesFor(['organizations.csv']);
		const asked = { kind: 'organization', attachments: [place.attachment], columns };

		expect((await calledBy(colleague, 'crm_record_import', asked)).body).toMatchObject({ errorCode: 'attachment_out_of_reach' });
		expect((await asSample('crm_record_import', asked)).body).toMatchObject({ errorCode: 'upload_gone' });
	}, networkHookTimeout);
});

describe("a path on the caller's own computer named in attachments", () => {
	const attachments = ['/Users/sample/Sample[wght].ttf'];
	const calls: [string, Record<string, unknown>][] = [
		['mail_message_send', { to: ['receiver@example.com'], subject: '견본', text: '견본', attachments }],
		['message_send', { targetType: 'directMessage', message: '견본', attachments }],
		['speech_transcribe', { attachments }],
		['crm_record_import', { kind: 'organization', attachments, columns: { name: '회사' } }]
	];

	test.each(calls)('is refused by %s with the way to send it', async (name, input) => {
		const refused = await asSample(name, input);
		expect(refused.status).toBe(400);
		expect(refused.body).toMatchObject({ errorCode: 'attachment_out_of_reach', retryable: true });
		expect(JSON.stringify(refused.body)).toContain('file_upload');
	}, networkHookTimeout);
});
