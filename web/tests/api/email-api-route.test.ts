import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { z } from 'zod';
import { addMember, controlPlane, issuePersonalAccessToken, provisionCompany } from '../../src/lib/server/control-plane';
import { keepMailAccount, asWritten } from '../../src/lib/server/mail-account';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { POST: sendEmail } = await import('../../src/routes/api/v1/emails/+server');
const { POST: sendBatch } = await import('../../src/routes/api/v1/emails/batch/+server');
const { GET: readEmail } = await import('../../src/routes/api/v1/emails/[id]/+server');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `email-api-${Date.now()}`;
const senderAddress = `${slug}-sender@example.test`;

type CompanyCall = { capability: string; body?: Record<string, unknown> };
type Answered = { status: number; body: unknown };

let companyID = '';
let sendersToken = '';
let readersToken = '';
let colleaguesToken = '';
let calls: CompanyCall[] = [];
let hostAnswer: (call: CompanyCall) => Answered = answeredLikeTheHost;

function answeredLikeTheHost(call: CompanyCall): Answered {
	if (call.capability === 'person.api.file') {
		return { status: 200, body: { file: { path: `/workspace/private/people/p1/api inbox/${String(call.body?.filename)}` } } };
	}
	return { status: 200, body: { toolName: 'mail_message_send', outcome: 'succeeded', result: { sent: true, messageID: `<${calls.length}@example.test>` } } };
}

const platform = {
	env: {
		COMPANY_CALLS: {
			callCompany: (_companyID: string, call: CompanyCall) => {
				calls.push(call);
				return Promise.resolve(hostAnswer(call));
			}
		}
	}
};

async function activeMember(email: string): Promise<string> {
	const memberID = await addMember(client, companyID, email);
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user?.id, status: 'active' }).eq('id', memberID);
	return memberID;
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Email API Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	const senderID = await activeMember(senderAddress);
	const colleagueID = await activeMember(`${slug}-colleague@example.test`);
	await keepMailAccount(client, { companyID, memberID: senderID }, asWritten({ email: senderAddress, displayName: '이샘플', imapHost: 'imap.example.test', smtpHost: 'smtp.example.test' }, senderAddress, null));
	sendersToken = await issuePersonalAccessToken(client, senderID, 'sender', 'delete');
	readersToken = await issuePersonalAccessToken(client, senderID, 'reader', 'read');
	colleaguesToken = await issuePersonalAccessToken(client, colleagueID, 'colleague', 'delete');
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

function asking(path: string, token: string | null, options: RequestInit = {}): Request {
	const headers = new Headers(options.headers);
	if (token) headers.set('Authorization', `Bearer ${token}`);
	return new Request(`https://api.example.test${path}`, { ...options, headers });
}

async function answerOf(response: Response): Promise<Answered> {
	return { status: response.status, body: await response.json() };
}

function event(request: Request, params: Record<string, string> = {}) {
	return { request, url: new URL(request.url), params, platform } as never;
}

function posted(path: string, token: string | null, body: unknown, headers: Record<string, string> = {}): Request {
	return asking(path, token, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
}

async function send(body: unknown, token: string | null = sendersToken, headers: Record<string, string> = {}): Promise<Answered> {
	return answerOf(await sendEmail(event(posted('/emails', token, body, headers))));
}

async function sendAll(body: unknown, headers: Record<string, string> = {}): Promise<Answered> {
	return answerOf(await sendBatch(event(posted('/emails/batch', sendersToken, body, headers))));
}

async function read(id: string, token = sendersToken): Promise<Answered> {
	return answerOf(await readEmail(event(asking(`/emails/${id}`, token), { id })));
}

function sentInputs(): Array<Record<string, unknown>> {
	return calls
		.filter((call) => call.capability === 'person.api.request')
		.map((call) => z.object({ payload: z.object({ input: z.record(z.string(), z.unknown()) }) }).parse(call.body).payload.input);
}

function idOf(answered: Answered): string {
	return z.object({ id: z.string() }).parse(answered.body).id;
}

function freshCalls(): void {
	calls = [];
	hostAnswer = answeredLikeTheHost;
}

const written = { to: 'reader@example.com', subject: 'Quarterly report', text: 'The report is ready.' };

describe('POST /emails', () => {
	test('sends from the connected account when from is left out, and GET answers what was sent', async () => {
		freshCalls();
		const sent = await send({ ...written, cc: 'copy@example.com', tags: [{ name: 'category', value: 'report' }] });
		expect(sent.status).toBe(200);
		expect(sentInputs()).toEqual([{ to: ['reader@example.com'], cc: ['copy@example.com'], subject: 'Quarterly report', text: 'The report is ready.' }]);
		const shown = await read(idOf(sent));
		expect(shown.status).toBe(200);
		expect(shown.body).toMatchObject({
			object: 'email',
			id: idOf(sent),
			from: `이샘플 <${senderAddress}>`,
			to: ['reader@example.com'],
			cc: ['copy@example.com'],
			subject: 'Quarterly report',
			last_event: 'sent',
			html: null,
			tags: [{ name: 'category', value: 'report' }]
		});
	});

	test('takes a display name given with the account address as the From name', async () => {
		freshCalls();
		const sent = await send({ ...written, from: `박예시 <${senderAddress.toUpperCase()}>`, html: '<p>Ready</p>', reply_to: ['replies@example.com'], headers: { 'X-Entity-Ref-ID': '42' } });
		expect(sent.status).toBe(200);
		expect(sentInputs()[0]).toMatchObject({ fromName: '박예시', html: '<p>Ready</p>', replyTo: ['replies@example.com'], headers: ['X-Entity-Ref-ID: 42'] });
	});

	test('refuses another from address the way Resend refuses an unverified domain, before sending', async () => {
		freshCalls();
		const refused = await send({ ...written, from: 'Somebody <somebody@example.org>' });
		expect(refused.status).toBe(403);
		expect(refused.body).toMatchObject({ statusCode: 403, name: 'validation_error' });
		expect(calls).toEqual([]);
	});

	test('answers a missing key, a reading key and a missing field in Resend\'s shape', async () => {
		expect((await send(written, null)).body).toMatchObject({ statusCode: 401, name: 'missing_api_key' });
		expect((await send(written, readersToken)).body).toMatchObject({ statusCode: 403, name: 'invalid_permission' });
		expect((await send({ to: 'reader@example.com', text: 'Hi' })).body).toEqual({ statusCode: 422, name: 'missing_required_field', message: 'Missing `subject` field.' });
		expect((await send({ ...written, scheduled_at: 'in 1 min' })).body).toMatchObject({ statusCode: 422, name: 'validation_error' });
	});

	test('materialises an inline image under its content id and names it to the tool', async () => {
		freshCalls();
		const sent = await send({
			...written,
			html: '<img src="cid:logo">',
			attachments: [{ filename: 'logo.png', content: btoa('not really a png'), content_id: 'logo', content_type: 'image/png' }]
		});
		expect(sent.status).toBe(200);
		expect(calls.find((call) => call.capability === 'person.api.file')?.body).toEqual({
			requester: senderAddress,
			permission: 'delete',
			filename: 'logo',
			object: expect.stringMatching(new RegExp(`^${companyID}/person/[0-9a-f-]{36}/upload/[0-9a-f-]{36}$`))
		});
		expect(sentInputs()[0].attachments).toEqual(['/workspace/private/people/p1/api inbox/logo']);
	});

	test('answers a refusal from the company computer in Resend\'s shape', async () => {
		freshCalls();
		hostAnswer = () => ({ status: 200, body: { toolName: 'mail_message_send', outcome: 'failed', message: 'mail tool failed: header From is written by the mail service' } });
		const refused = await send(written);
		expect(refused.body).toEqual({ statusCode: 422, name: 'validation_error', message: 'mail tool failed: header From is written by the mail service' });
	});
});

describe('the Idempotency-Key header', () => {
	test('answers the first response again without sending, and refuses the key with another body', async () => {
		freshCalls();
		const key = { 'Idempotency-Key': `welcome/${slug}` };
		const first = await send(written, sendersToken, key);
		const again = await send(written, sendersToken, key);
		expect(again).toEqual(first);
		expect(sentInputs().length).toBe(1);
		expect((await send({ ...written, subject: 'Changed' }, sendersToken, key)).body).toMatchObject({ statusCode: 409, name: 'invalid_idempotent_request' });
	});

	test('is released when the send fails, so the same request can be tried again', async () => {
		freshCalls();
		const key = { 'Idempotency-Key': `retry/${slug}` };
		hostAnswer = () => ({ status: 503, body: { error: 'the company gateway is not configured' } });
		expect((await send(written, sendersToken, key)).status).toBe(503);
		hostAnswer = answeredLikeTheHost;
		expect((await send(written, sendersToken, key)).status).toBe(200);
	});

	test('refuses a key longer than 256 characters', async () => {
		expect((await send(written, sendersToken, { 'Idempotency-Key': 'k'.repeat(257) })).body).toMatchObject({ statusCode: 400, name: 'invalid_idempotency_key' });
	});
});

describe('POST /emails/batch', () => {
	test('sends each email and answers their ids in order', async () => {
		freshCalls();
		const sent = await sendAll([written, { ...written, to: ['second@example.com'] }]);
		expect(sent.status).toBe(200);
		const { data } = z.object({ data: z.array(z.object({ id: z.string() })) }).parse(sent.body);
		expect(data.length).toBe(2);
		expect(sentInputs().map((input) => input.to)).toEqual([['reader@example.com'], ['second@example.com']]);
		expect((await read(data[1].id)).body).toMatchObject({ to: ['second@example.com'] });
	});

	test('checks every email before sending any', async () => {
		freshCalls();
		expect((await sendAll([written, { ...written, from: 'somebody@example.org' }])).status).toBe(403);
		expect((await sendAll([written, { ...written, attachments: [{ filename: 'a.txt', content: btoa('a') }] }])).body).toMatchObject({ statusCode: 422, name: 'validation_error' });
		expect((await sendAll(Array.from({ length: 101 }, () => written))).status).toBe(422);
		expect((await sendAll(written)).status).toBe(422);
		expect(calls).toEqual([]);
	});
});

describe('GET /emails/{id}', () => {
	test('answers only the caller\'s own email', async () => {
		freshCalls();
		const id = idOf(await send(written));
		expect((await read(id, colleaguesToken)).body).toMatchObject({ statusCode: 404, name: 'not_found' });
		expect((await read('not-a-uuid')).body).toMatchObject({ statusCode: 422, name: 'invalid_parameter' });
	});
});
