import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { fullPublicAPIPermission, type PublicAPIPermission } from '../../src/lib/public-api-permission';
import { assetBucket, newUploadPath } from '../../src/lib/file-store/address';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { toolCalledByMember } = await import('../../src/lib/server/public-api/tool-call');

type CallingMember = Parameters<typeof toolCalledByMember>[1];
type CarriedCall = { capability: string; body?: Record<string, unknown> };

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `person-picture-${Date.now()}`;
const onePixel = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (character) => character.charCodeAt(0));

let companyID = '';
let sample: CallingMember;
let colleague: CallingMember;
let carried: CarriedCall[] = [];
let messengerAnswer = { status: 200, body: {} as unknown };

const companyCalls = {
	callCompany: async (_companyID: string, call: CarriedCall) => {
		carried.push(call);
		return messengerAnswer;
	}
};

async function memberCallingWithAClient(name: string): Promise<CallingMember> {
	const email = `${slug}-${name}@example.test`;
	const memberID = await addMember(client, companyID, email);
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user?.id, status: 'active' }).eq('id', memberID);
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

async function asSample(name: string, input: Record<string, unknown>, permission: PublicAPIPermission = fullPublicAPIPermission) {
	const place = { environment: { COMPANY_CALLS: companyCalls } as never, appAddress: 'https://example.test' };
	return heldToTheContract(name, await toolCalledByMember(place, { ...sample, permission }, name, { input }));
}

async function pictureUploadedBy({ caller, memberID }: CallingMember, contentType = 'image/png'): Promise<string> {
	const path = newUploadPath(companyID, memberID);
	const { error } = await caller.storage.from(assetBucket).upload(path, onePixel, { contentType });
	if (error) throw new Error(error.message);
	return path;
}

async function pictureShownFor({ memberID }: CallingMember): Promise<string | null> {
	const { data, error } = await client.from('member').select('profile_image').eq('id', memberID).single();
	if (error) throw new Error(error.message);
	return data.profile_image;
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Person Picture Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	sample = await memberCallingWithAClient('sample');
	colleague = await memberCallingWithAClient('colleague');
}, networkHookTimeout);

beforeEach(() => {
	carried = [];
	messengerAnswer = { status: 200, body: {} };
});

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
}, networkHookTimeout);

describe('person_picture_set', () => {
	test('changes nothing when the messenger does not take the picture, and says why', async () => {
		const attachments = [await pictureUploadedBy(sample)];

		messengerAnswer = { status: 409, body: { error: 'this member has no messenger account' } };
		expect((await asSample('person_picture_set', { attachments })).body).toMatchObject({ errorCode: 'messenger_not_linked' });
		messengerAnswer = { status: 502, body: { error: 'the messenger is down' } };
		expect((await asSample('person_picture_set', { attachments })).body).toMatchObject({ errorCode: 'messenger_unavailable' });
		messengerAnswer = { status: 400, body: { error: 'person.api.picture is asked for by a member, and none was named' } };
		expect((await asSample('person_picture_set', { attachments })).body).toMatchObject({ errorCode: 'host_behind' });

		expect(await pictureShownFor(sample)).toBeNull();
	}, networkHookTimeout);

	test('shows an upload as the requester own picture, in the messenger and in the record', async () => {
		const answered = await asSample('person_picture_set', { attachments: [await pictureUploadedBy(sample)] });

		expect(answered.body).toMatchObject({ result: { personID: sample.memberID } });
		expect(await pictureShownFor(sample)).toStartWith(`${companyID}/file/`);
		expect(await pictureShownFor(colleague)).toBeNull();
		const [toTheMessenger] = carried.filter(({ capability }) => capability === 'person.api.picture');
		expect(toTheMessenger.body?.memberID).toBe(sample.memberID);
		expect(toTheMessenger.body?.object).toStartWith(`${companyID}/person/${sample.memberID}/upload/`);
	}, networkHookTimeout);

	test('takes no colleague upload and names nobody else', async () => {
		const attachments = [await pictureUploadedBy(colleague)];
		const own = [await pictureUploadedBy(sample)];

		expect((await asSample('person_picture_set', { attachments })).status).toBe(400);
		expect((await asSample('person_picture_set', { attachments: own, personHint: colleague.email })).status).toBe(400);
		expect(carried).toEqual([]);
		expect(await pictureShownFor(colleague)).toBeNull();
	}, networkHookTimeout);

	test('is refused to a token that only reads', async () => {
		expect((await asSample('person_picture_set', { attachments: [await pictureUploadedBy(sample)] }, 'read')).status).toBe(403);
		expect(carried).toEqual([]);
	}, networkHookTimeout);

	test('refuses a file no browser shows as a picture before the messenger hears of it', async () => {
		expect((await asSample('person_picture_set', { attachments: [await pictureUploadedBy(sample, 'application/pdf')] })).status).toBe(400);
		expect(carried).toEqual([]);
	}, networkHookTimeout);
});
