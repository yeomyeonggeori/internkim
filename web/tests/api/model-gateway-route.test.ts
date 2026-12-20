import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, controlPlane, issuePersonalAccessToken, provisionCompany } from '../../src/lib/server/control-plane';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { createMockFetch } from '../unit/test-fetch';
import inferenceProviders from '../../../internal/modelladder/inference_providers.json';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { POST: chatCompletionsRoute } = await import('../../src/routes/api/v1/chat/completions/+server');
const { POST: messagesRoute } = await import('../../src/routes/api/v1/messages/+server');

type ModelCallEvent = { request: Request; platform: unknown };
type ModelRoute = (event: ModelCallEvent) => Promise<Response>;

const askChatCompletions: ModelRoute = (event) =>
	Promise.resolve(chatCompletionsRoute(event as unknown as Parameters<typeof chatCompletionsRoute>[0]));
const askMessages: ModelRoute = (event) => Promise.resolve(messagesRoute(event as unknown as Parameters<typeof messagesRoute>[0]));

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `model-gateway-${Date.now()}`;
const memberEmail = `${slug}-member@example.test`;
const sellingDeployment = { OPENROUTER_API_KEY: 'sk-or-illustrative', MODEL_CREDIT_DOLLARS: '1' };
const everyListedProvider = { only: inferenceProviders.map((provider) => provider.slug), data_collection: 'deny' };

let companyID = '';
let memberID = '';
let writersToken = '';
let readersToken = '';
let hostSession = '';

type HeardByOpenRouter = { url: string; authorization: string; body: Record<string, unknown> };
type Answered = { status: number; text: string; serverTiming: string };

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Model Gateway Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	memberID = await addMember(client, companyID, memberEmail);
	const { data: account } = await client.auth.admin.createUser({ email: memberEmail, email_confirm: true });
	await client.from('member').update({ user_id: account.user?.id, status: 'active' }).eq('id', memberID);
	writersToken = await issuePersonalAccessToken(client, memberID, 'writer', 'write');
	readersToken = await issuePersonalAccessToken(client, memberID, 'reader', 'read');
	hostSession = (await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, companyID)).session.accessToken;

	const paid = await client.rpc('company_subscription_invoice_paid', {
		target_company: companyID,
		target_event: `evt_${slug}`,
		target_customer: `cus_${slug}`,
		target_subscription: `sub_${slug}`,
		granted_credits: 100,
		opens_period: true,
		period_ends_at: new Date(Date.now() + 30 * 86_400_000).toISOString()
	});
	if (paid.error) throw new Error(paid.error.message);
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

async function withOpenRouterAnswering(answer: () => Response, heard: HeardByOpenRouter[], call: () => Promise<Answered>): Promise<Answered> {
	const originalFetch = globalThis.fetch;
	globalThis.fetch = createMockFetch(async (input, options) => {
		const request = new Request(input, options);
		if (!request.url.startsWith('https://openrouter.ai/')) return originalFetch(input, options);
		heard.push({ url: request.url, authorization: request.headers.get('authorization') ?? '', body: await request.json() });
		return answer();
	});
	try {
		return await call();
	} finally {
		globalThis.fetch = originalFetch;
	}
}

async function ask(
	route: ModelRoute,
	bearer: string,
	body: Record<string, unknown>,
	options: { environment?: Record<string, string>; headers?: Record<string, string> } = {}
): Promise<Answered> {
	const background: Promise<unknown>[] = [];
	const request = new Request('https://space.example.test/api/v1/model-call', {
		method: 'POST',
		headers: { ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), 'Content-Type': 'application/json', ...options.headers },
		body: JSON.stringify(body)
	});
	const platform = { env: options.environment ?? sellingDeployment, context: { waitUntil: (work: Promise<unknown>) => background.push(work) } };
	try {
		const response = await route({ request, platform });
		const text = await response.text();
		await Promise.all(background);
		return { status: response.status, text, serverTiming: response.headers.get('server-timing') ?? '' };
	} catch (thrown) {
		const refusal = thrown as { status?: number; body?: { message?: string } };
		if (typeof refusal.status !== 'number') throw thrown;
		return { status: refusal.status, text: refusal.body?.message ?? '', serverTiming: '' };
	}
}

async function usageLines(): Promise<{ member_id: string | null; credits: number }[]> {
	const { data, error } = await client
		.from('company_credit_entry')
		.select('member_id, credits')
		.eq('company_id', companyID)
		.eq('entry_kind', 'usage')
		.order('created_at');
	if (error) throw new Error(error.message);
	return data;
}

function answerCosting(cost: number): () => Response {
	return () => Response.json({ id: 'answer-1', usage: { input_tokens: 3, output_tokens: 5, cost } });
}

describe("a member's token", () => {
	test('reaches Claude by the name Claude Code gives it, and is charged what OpenRouter reports', async () => {
		const heard: HeardByOpenRouter[] = [];
		const answered = await withOpenRouterAnswering(answerCosting(2.5), heard, () =>
			ask(askMessages, writersToken, { model: 'claude-opus-5-5', max_tokens: 16, messages: [{ role: 'user', content: 'hi' }] })
		);

		expect(answered.status).toBe(200);
		expect(heard).toEqual([
			{
				url: 'https://openrouter.ai/api/v1/messages',
				authorization: 'Bearer sk-or-illustrative',
				body: { model: 'anthropic/claude-opus-5.5', max_tokens: 16, messages: [{ role: 'user', content: 'hi' }], provider: everyListedProvider }
			}
		]);
		expect(await usageLines()).toEqual([{ member_id: memberID, credits: -3 }]);
	}, networkHookTimeout);

	test('is charged for a stream in the background, from the usage its last chunk carries', async () => {
		const heard: HeardByOpenRouter[] = [];
		const stream = 'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: {"choices":[],"usage":{"cost":1.5}}\n\ndata: [DONE]\n\n';
		const answered = await withOpenRouterAnswering(
			() => new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } }),
			heard,
			() => ask(askChatCompletions, writersToken, { model: 'example/model', stream: true, messages: [] })
		);

		expect(answered).toMatchObject({ status: 200, text: stream });
		expect(heard[0].body).toEqual({ model: 'example/model', stream: true, messages: [], usage: { include: true }, provider: everyListedProvider });
		expect((await usageLines()).at(-1)).toEqual({ member_id: memberID, credits: -2 });
	}, networkHookTimeout);

	test('reaches Claude when Claude Code presents it as an Anthropic API key', async () => {
		const heard: HeardByOpenRouter[] = [];
		const answered = await withOpenRouterAnswering(answerCosting(1), heard, () =>
			ask(askMessages, '', { model: 'claude-opus-5-5', max_tokens: 16, messages: [] }, { headers: { 'x-api-key': writersToken } })
		);

		expect(answered.status).toBe(200);
		expect(heard[0].authorization).toBe('Bearer sk-or-illustrative');
	}, networkHookTimeout);

	test('that may only read reaches no model, and Claude Code hears why in Anthropic words', async () => {
		const heard: HeardByOpenRouter[] = [];
		const answered = await withOpenRouterAnswering(answerCosting(1), heard, () =>
			ask(askMessages, readersToken, { model: 'claude-opus-5-5', max_tokens: 16, messages: [] })
		);

		expect(answered.status).toBe(403);
		expect(JSON.parse(answered.text)).toMatchObject({ type: 'error', error: { type: 'permission_error' } });
		expect(heard).toEqual([]);
	}, networkHookTimeout);

	test('reaches no model on a deployment that prices no credit', async () => {
		const heard: HeardByOpenRouter[] = [];
		const answered = await withOpenRouterAnswering(answerCosting(1), heard, () =>
			ask(askChatCompletions, writersToken, { model: 'example/model', messages: [] }, { environment: { OPENROUTER_API_KEY: 'sk-or-illustrative' } })
		);

		expect(answered.status).toBe(402);
		expect(JSON.parse(answered.text)).toMatchObject({ error: { type: 'insufficient_quota' } });
		expect(heard).toEqual([]);
	}, networkHookTimeout);
});

describe("the company's computer", () => {
	test('is charged to the company when the member it names has left the record', async () => {
		const departedEmail = `${slug}-departed@example.test`;
		const departedID = await addMember(client, companyID, departedEmail);
		await client.from('member').update({ status: 'withdrawn' }).eq('id', departedID);
		const linesBefore = (await usageLines()).length;
		await withOpenRouterAnswering(answerCosting(1), [], () =>
			ask(askChatCompletions, hostSession, { model: 'example/model', messages: [] }, { headers: { 'X-INTERNKIM-REQUESTER-EMAIL': departedEmail } })
		);

		expect((await usageLines()).slice(linesBefore)).toEqual([{ member_id: null, credits: -1 }]);
	}, networkHookTimeout);

	test('is charged to the member it names, and to the company when it names nobody', async () => {
		const linesBefore = (await usageLines()).length;
		const heard: HeardByOpenRouter[] = [];
		await withOpenRouterAnswering(answerCosting(1), heard, async () => {
			await ask(askChatCompletions, hostSession, { model: 'example/model', messages: [] }, { headers: { 'X-INTERNKIM-REQUESTER-EMAIL': memberEmail.toUpperCase() } });
			return ask(askChatCompletions, hostSession, { model: 'example/model', messages: [] });
		});

		expect(heard).toHaveLength(2);
		expect((await usageLines()).slice(linesBefore)).toEqual([
			{ member_id: memberID, credits: -1 },
			{ member_id: null, credits: -1 }
		]);
	}, networkHookTimeout);
});

describe('a model call', () => {
	test('reaches only the providers the privacy policy names, and is refused when it names none of them', async () => {
		const heard: HeardByOpenRouter[] = [];
		const narrowed = await withOpenRouterAnswering(answerCosting(0), heard, () =>
			ask(askChatCompletions, writersToken, { model: 'example/model', messages: [], provider: { only: ['deepinfra', 'unlisted-host'], sort: 'throughput' } })
		);
		const refused = await withOpenRouterAnswering(answerCosting(0), heard, () =>
			ask(askChatCompletions, writersToken, { model: 'example/model', messages: [], provider: { only: ['unlisted-host'] } })
		);

		expect(narrowed.status).toBe(200);
		expect(refused.status).toBe(400);
		expect(heard.map((call) => call.body.provider)).toEqual([{ only: ['deepinfra'], sort: 'throughput', data_collection: 'deny' }]);
	}, networkHookTimeout);

	test("refuses training even when the call allows it, and asks for zero data retention when the company does", async () => {
		await client.from('company').update({ rules: { modelDataPolicy: { refusesTraining: false, zeroDataRetention: true } } }).eq('id', companyID);
		const heard: HeardByOpenRouter[] = [];
		try {
			await withOpenRouterAnswering(answerCosting(0), heard, () =>
				ask(askChatCompletions, writersToken, { model: 'example/model', messages: [], provider: { data_collection: 'allow' } })
			);
		} finally {
			await client.from('company').update({ rules: {} }).eq('id', companyID);
		}

		expect(heard[0].body.provider).toEqual({ only: everyListedProvider.only, data_collection: 'deny', zdr: true });
	}, networkHookTimeout);
});

describe('a member past the limit each member may spend', () => {
	test('is refused as unpaid before OpenRouter hears the call', async () => {
		await client.from('company').update({ rules: { creditPolicy: { usageLimit: 1 } } }).eq('id', companyID);
		const heard: HeardByOpenRouter[] = [];
		const answered = await withOpenRouterAnswering(answerCosting(1), heard, () =>
			ask(askChatCompletions, writersToken, { model: 'example/model', messages: [] })
		);

		expect(answered.status).toBe(402);
		expect(JSON.parse(answered.text)).toMatchObject({ error: { message: 'usage_limit', type: 'insufficient_quota' } });
		expect(heard).toEqual([]);
	}, networkHookTimeout);
});

describe('a computer the company is not held by', () => {
	test('is refused as another box, before OpenRouter hears the call, even when its credits would refuse it too', async () => {
		await client.from('company').update({ rules: { creditPolicy: { usageLimit: 1 } } }).eq('id', companyID);
		const standby = await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, companyID);
		const heard: HeardByOpenRouter[] = [];
		const answered = await withOpenRouterAnswering(answerCosting(1), heard, () =>
			ask(askChatCompletions, standby.session.accessToken, { model: 'example/model', messages: [] }, { headers: { 'X-INTERNKIM-REQUESTER-EMAIL': memberEmail } })
		);

		expect(answered.status).toBe(409);
		expect(heard).toEqual([]);
	}, networkHookTimeout);
});

describe('a member past the limit the company computer names', () => {
	test('is refused as unpaid before OpenRouter hears the call', async () => {
		await client.from('company').update({ rules: { creditPolicy: { usageLimit: 1 } } }).eq('id', companyID);
		const heard: HeardByOpenRouter[] = [];
		const answered = await withOpenRouterAnswering(answerCosting(1), heard, () =>
			ask(askChatCompletions, hostSession, { model: 'example/model', messages: [] }, { headers: { 'X-INTERNKIM-REQUESTER-EMAIL': memberEmail } })
		);

		expect(answered.status).toBe(402);
		expect(heard).toEqual([]);
	}, networkHookTimeout);
});

describe('an answered model call', () => {
	test('tells its caller how long the admission and OpenRouter each took', async () => {
		await client.from('company').update({ rules: {} }).eq('id', companyID);
		const answered = await withOpenRouterAnswering(answerCosting(1), [], () => ask(askChatCompletions, hostSession, { model: 'example/model', messages: [] }));

		expect(answered.status).toBe(200);
		expect(answered.serverTiming).toMatch(/^admission;dur=\d+, upstream;dur=\d+$/);
	}, networkHookTimeout);
});
