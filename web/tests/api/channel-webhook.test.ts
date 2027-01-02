import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember, sessionForPlatformIdentity } from '../../src/lib/server/control-plane';
import { connectMessengerAccount } from '../../src/lib/server/member-credential';
import { webhookAllowCapability, webhookPostCapability } from '../../src/lib/messenger/webhook-capabilities';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';
import type { CompanyAnswer } from '../../src/lib/server/public-api/company-call';
import { claimABoxWithItsSession, releaseTheClaimedBox, type ClaimedBoxWithSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord } = await import('../../src/lib/server/public-api/record');
const { newWebhookIn, webhookAddressReplaced, webhookMade } = await import('../../src/lib/server/channel-webhook/give-an-address');
const { largestWebhookBodyBytes, postTakenFromOutside, webhookPostsAMinute } = await import('../../src/lib/server/channel-webhook/take-a-post');
const { POST: makeWebhook } = await import('../../src/routes/api/v1/channel-webhooks/+server');

const networkHookTimeout = 60_000;
const credentials = { projectURL, publishableKey, serviceRoleKey, signingKey };
const record = controlPlane(credentials);
const slug = `webhooks-${Date.now()}`;
const now = new Date('2027-01-02T00:00:00.000Z');
const appAddress = 'https://app.example.test';
const environment = { GATEWAY_URL: 'https://gateway.example.test', GATEWAY_ADMIN_TOKEN: 'gateway-token' };
const channelID = 'channel-1';

type Carried = { capability: string; body: Record<string, unknown> };

let companyID = '';
let ownerID = '';
let memberID = '';
let ownRole = 'owner';
let carried: Carried[] = [];
let companyAnswers: CompanyAnswer = { status: 200, body: {} };

beforeAll(async () => {
	const provisioned = await provisionCompany(
		record,
		{ name: 'Webhook Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-owner@example.test`
	);
	companyID = provisioned.companyID;
	ownerID = await signedIn(provisioned.adminMemberID, `${slug}-owner@example.test`);
	memberID = await signedIn(await addMember(record, companyID, `${slug}-member@example.test`), `${slug}-member@example.test`);
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await record.from('member').select('user_id').eq('company_id', companyID);
	await record.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await record.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

beforeEach(async () => {
	await record.from('channel_webhook').delete().eq('company_id', companyID);
	ownRole = 'owner';
	carried = [];
	companyAnswers = { status: 200, body: {} };
});

async function signedIn(signingIn: string, email: string): Promise<string> {
	const { data: account } = await record.auth.admin.createUser({ email, email_confirm: true });
	await record.from('member').update({ user_id: account.user?.id, status: 'active' }).eq('id', signingIn);
	return signingIn;
}

const transport = async (_url: string, options: { body: string }) => {
	carried.push(JSON.parse(options.body) as Carried);
	return { status: 200, json: async () => companyAnswers };
};

const askTheCompany = async (toolName: string) => ({
	status: 200,
	body: { tool: toolName, outcome: 'succeeded', result: { channelID, name: '배포', visibility: 'open', isMember: true, ownRole } }
});

const giver = (requesterID: string) => ({ accountDirectory: record, companyID, requesterID, environment, appAddress, transport });

function secretIn(address: string): string {
	return address.split('/').at(-1) ?? '';
}

async function madeWebhook(name = '배포 알림', requesterID = ownerID): Promise<{ webhookID: string; secret: string }> {
	const { webhook, address } = await webhookMade(giver(requesterID), { channelID, name });
	carried = [];
	companyAnswers = { status: 200, body: { messageID: 'posted-1' } };
	return { webhookID: webhook.webhookID, secret: secretIn(address) };
}

function posted(secret: string, body: string | ReadableStream<Uint8Array>) {
	return postTakenFromOutside({ environment, record, transport }, secret, new Request(appAddress, { method: 'POST', body }));
}

async function invoke(name: string, input: Record<string, unknown>, requesterID: string) {
	const session = await sessionForMember(credentials, requesterID);
	const caller = asMember(credentials, session.accessToken);
	const place = { environment: {}, appAddress, askTheCompany };
	return heldToTheContract(name, await runToolOverTheRecord(caller, record, requesterID, name, input, now, leavesTaskLabelsUndecided, [], place));
}

describe('making a webhook', () => {
	test('asks the messenger to let webhooks into the channel as the person who asked, and shows the address once', async () => {
		const made = await webhookMade(giver(ownerID), { channelID, name: '배포 알림' });

		expect(carried).toMatchObject([{ capability: webhookAllowCapability, body: { memberID: ownerID, channelID } }]);
		expect(made.address).toMatch(/^https:\/\/app\.example\.test\/api\/v1\/hooks\/ikw_[0-9a-f]{64}$/);
		const { data } = await record.from('channel_webhook').select('*').eq('id', made.webhook.webhookID).single();
		expect(JSON.stringify(data)).not.toContain(secretIn(made.address).slice('ikw_'.length));
	});

	test('leaves nothing behind when the messenger refuses', async () => {
		const refused = async (answer: CompanyAnswer) => {
			companyAnswers = answer;
			return webhookMade(giver(memberID), { channelID, name: '몰래' }).catch((refusal: unknown) => refusal);
		};

		expect(await refused({ status: 409, body: { error: 'no', reason: 'not-owner-or-admin' } })).toMatchObject({ status: 403 });
		expect(await refused({ status: 400, body: { error: 'webhook.allow is asked for by a member, and none was named' } })).toMatchObject({ errorCode: 'host_behind' });
		expect(await refused({ status: 503, body: { error: 'server_offline' } })).toMatchObject({ status: 502 });

		const { count } = await record.from('channel_webhook').select('id', { count: 'exact', head: true }).eq('company_id', companyID);
		expect(count).toBe(0);
	});

	test('keeps one by each name, and a name of one line', async () => {
		await madeWebhook();

		await expect(webhookMade(giver(ownerID), { channelID, name: '배포 알림' })).rejects.toMatchObject({ status: 409 });
		expect(() => newWebhookIn({ channelID, name: '배포\n알림' })).toThrow('one line');
		expect(newWebhookIn({ channelID, name: ' 배포 알림 ' }).name).toBe('배포 알림');
	});
});

describe('an address', () => {
	test('posts to its own channel, whatever channel or name the service writes', async () => {
		const { secret } = await madeWebhook();

		const answered = await posted(secret, JSON.stringify({ text: '배포 끝 <https://example.test/1|#1>', channel: '#general', username: '대표' }));

		expect(answered).toEqual({ status: 200, body: 'ok' });
		expect(carried).toMatchObject([{
			capability: webhookPostCapability,
			body: { channelID, webhookName: '배포 알림', message: '배포 끝 [#1](https://example.test/1)' }
		}]);
	});

	test('carries a mention as the words it is', async () => {
		const { secret } = await madeWebhook();

		await posted(secret, JSON.stringify({ text: '<!channel> <@U1> &lt;@everyone&gt;' }));

		expect(carried[0].body.message).toBe('<!channel> <@U1> <@everyone>');
	});

	test('is refused once its webhook is deleted, and nothing reaches the company', async () => {
		const { secret } = await madeWebhook();
		await invoke('channel_webhook_delete', { channelHint: '배포', webhookHint: '배포 알림' }, ownerID);

		expect(await posted(secret, '{"text":"늦은 글"}')).toEqual({ status: 404, body: 'no_service' });
		expect(await posted('not-an-address', '{"text":"글"}')).toEqual({ status: 404, body: 'no_service' });
		expect(carried).toEqual([]);
	});

	test('is replaced by the next one, and the earlier one stops', async () => {
		const { webhookID, secret } = await madeWebhook();

		const replaced = await webhookAddressReplaced(giver(ownerID), webhookID);
		companyAnswers = { status: 200, body: { messageID: 'posted-1' } };

		expect((await posted(secret, '{"text":"글"}')).status).toBe(404);
		expect((await posted(secretIn(replaced.address), '{"text":"글"}')).status).toBe(200);
	});

	test('takes only so much, only so often, and only words', async () => {
		const { webhookID, secret } = await madeWebhook();
		const endless = new ReadableStream<Uint8Array>({ pull: (controller) => controller.enqueue(new Uint8Array(largestWebhookBodyBytes)) });

		expect(await posted(secret, JSON.stringify({ text: 'x'.repeat(largestWebhookBodyBytes) }))).toEqual({ status: 413, body: 'payload_too_large' });
		expect(await posted(secret, endless)).toEqual({ status: 413, body: 'payload_too_large' });
		expect(await posted(secret, 'text=hello')).toEqual({ status: 400, body: 'invalid_payload' });
		expect(await posted(secret, '{"text":"  ","attachments":[{"text":"x"}]}')).toEqual({ status: 400, body: 'no_text' });
		await record.from('channel_webhook').update({ paced_until: new Date(Date.now() + 60_000).toISOString() }).eq('id', webhookID);
		const refused = await posted(secret, '{"text":"너무 많음"}');

		expect(refused).toMatchObject({ status: 429, body: 'rate_limited' });
		expect(refused.retryAfterSecond).toBeGreaterThan(0);
		expect(carried).toEqual([]);
	});

	test('takes a minute of posts at once and no more', async () => {
		const { secret } = await madeWebhook();

		const answered = await Promise.all(Array.from({ length: webhookPostsAMinute + 5 }, () => posted(secret, '{"text":"글"}')));

		const taken = answered.filter(({ status }) => status === 200).length;
		expect(taken).toBeGreaterThanOrEqual(webhookPostsAMinute);
		expect(taken).toBeLessThan(webhookPostsAMinute + 5);
	});

	test('says to send again when the company\'s computer is off or late, and keeps nothing', async () => {
		const { secret } = await madeWebhook();

		for (const status of [503, 504, 502]) {
			companyAnswers = { status, body: { error: 'server_offline' } };
			expect(await posted(secret, '{"text":"글"}')).toEqual({ status: 503, body: 'company_computer_unavailable', retryAfterSecond: 30 });
		}
	});

	test('says when sending again would not help', async () => {
		const { secret } = await madeWebhook();

		companyAnswers = { status: 200, body: { refusal: 'archived' } };
		expect(await posted(secret, '{"text":"글"}')).toEqual({ status: 410, body: 'channel_is_archived' });
		companyAnswers = { status: 200, body: { refusal: 'refused' } };
		expect(await posted(secret, '{"text":"글"}')).toEqual({ status: 403, body: 'action_prohibited' });
	});
});

describe('the webhooks of a channel', () => {
	test('are listed to whoever manages it, without their addresses', async () => {
		const { secret } = await madeWebhook();
		await posted(secret, '{"text":"글"}');

		const listed = await invoke('channel_webhook_list', { channelHint: '배포' }, ownerID);

		expect(listed.body).toMatchObject({
			result: { count: 1, webhooks: [{ name: '배포 알림', holder: { personID: ownerID }, hasHolderLeft: false, lastUsedAt: expect.any(String) }] }
		});
		expect(JSON.stringify(listed.body)).not.toContain('ikw_');
	});

	test('are nobody else\'s to see or delete', async () => {
		await madeWebhook();
		ownRole = 'member';

		expect((await invoke('channel_webhook_list', { channelHint: '배포' }, memberID)).status).toBe(403);
		expect((await invoke('channel_webhook_delete', { channelHint: '배포', webhookHint: '배포 알림' }, memberID)).status).toBe(403);
	});

	test('go on when whoever took the address leaves, and say that they left', async () => {
		const { secret } = await madeWebhook('폼', memberID);
		await record.from('member').update({ status: 'departed' }).eq('id', memberID);

		expect((await posted(secret, '{"text":"글"}')).status).toBe(200);
		const listed = await invoke('channel_webhook_list', { channelHint: '배포' }, ownerID);
		await record.from('member').update({ status: 'active' }).eq('id', memberID);

		expect(listed.body).toMatchObject({ result: { webhooks: [{ name: '폼', holder: { personID: memberID }, hasHolderLeft: true }] } });
	});
});

describe('who may take an address', () => {
	let box: ClaimedBoxWithSession;

	beforeAll(async () => {
		box = await claimABoxWithItsSession(credentials, companyID);
		await connectMessengerAccount(record, companyID, {
			memberID: ownerID, platform: 'buzz', kind: 'buzz-secret', externalID: `${slug}-owner`, name: 'Owner', secret: `${slug}-secret`
		});
	}, networkHookTimeout);

	afterAll(async () => {
		await releaseTheClaimedBox(record, companyID, box);
	}, networkHookTimeout);

	const ask = (accessToken: string) =>
		Promise.resolve(makeWebhook({
			request: new Request(appAddress, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ channelID, name: '배포 알림' }) }),
			url: new URL(appAddress),
			platform: undefined
		} as unknown as Parameters<typeof makeWebhook>[0]));

	test('a person, and never the agent acting for them', async () => {
		const agent = await sessionForPlatformIdentity(credentials, box.session.accessToken, 'buzz', `${slug}-owner`);
		const person = await sessionForMember(credentials, ownerID);

		await expect(ask(agent.accessToken)).rejects.toMatchObject({ status: 403 });
		expect((await ask(person.accessToken)).status).toBe(502);
	});
});
