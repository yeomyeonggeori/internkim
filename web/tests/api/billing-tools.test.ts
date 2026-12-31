import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import type { ToolBearer } from '../../src/lib/server/public-api/record/company';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';
import type { CompanyInvoicePage as InvoicePage } from '../../src/lib/company/billing-contract';
import { whileAnswering } from '../support/stand-in-service';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord } = await import('../../src/lib/server/public-api/record');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `billing-tools-${Date.now()}`;
const now = new Date();
const environment = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey
};

type Caller = { memberID: string; accessToken: string; client: ReturnType<typeof asMember> };

let companyID = '';
let sample: Caller;
let admin: Caller;

async function signedInMember(memberID: string, email: string): Promise<Caller> {
	const { data: account, error } = await client.auth.admin.createUser({ email, email_confirm: true });
	if (error) throw new Error(`the test could not create ${email}: ${error.message}`);
	await client.from('member').update({ user_id: account.user.id, status: 'active' }).eq('id', memberID);
	const { accessToken } = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return { memberID, accessToken, client: asMember({ projectURL, publishableKey }, accessToken) };
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Billing Tools Sample', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	const sampleID = await addMember(client, companyID, `${slug}-sample@example.test`);
	sample = await signedInMember(sampleID, `${slug}-sample@example.test`);
	admin = await signedInMember(provisioned.adminMemberID, `${slug}-admin@example.test`);
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

const billed = { ...environment, STRIPE_SECRET_KEY: 'sk_test_unused', STRIPE_TOP_UP_RATES: '{"krw": 2}' };

async function calledBy(caller: Caller, name: string, input: Record<string, unknown>, asked: Record<string, string> = billed) {
	const place = { environment: asked, appAddress: 'https://intern.example.test' };
	const bearer: ToolBearer = { accessToken: caller.accessToken, permission: 'read', tokenName: 'laptop', isAgentSession: false };
	return heldToTheContract(
		name,
		await runToolOverTheRecord(
			caller.client, client, caller.memberID, name, input, now, leavesTaskLabelsUndecided,
			[], place, undefined, undefined, undefined, bearer
		)
	);
}

function resultOf<Result>(answer: { status: number; body: unknown }): Result {
	expect(answer.status).toBe(200);
	return (answer.body as { result: Result }).result;
}

function refusalOf(answer: { status: number; body: unknown }): { status: number; error: string; errorCode?: string } {
	return { status: answer.status, ...(answer.body as { error: string; errorCode?: string }) };
}

function asAdmin(name: string, input: Record<string, unknown> = {}, asked?: Record<string, string>) {
	return calledBy(admin, name, input, asked);
}

function asSample(name: string, input: Record<string, unknown> = {}) {
	return calledBy(sample, name, input);
}

function stripeInvoice(id: string) {
	return {
		id,
		created: 1794000000,
		status: 'paid',
		total: 40000,
		amount_paid: 40000,
		currency: 'krw',
		description: null,
		hosted_invoice_url: `https://invoice.stripe.example.test/${id}`,
		lines: { data: [{ description: '2 × InternKim seat' }] },
		payments: { data: [{ payment: { payment_intent: `pi_${id}` } }] }
	};
}

function stripeOfTheCompany(asked: string[] = []) {
	return (request: Request): Response | undefined => {
		const address = new URL(request.url);
		if (address.hostname !== 'api.stripe.com') return undefined;
		asked.push(`${request.method} ${address.pathname}`);
		if (address.pathname.endsWith('/charges')) return Response.json({ data: [], has_more: false });
		if (address.pathname.endsWith('/invoiceitems')) {
			return Response.json({ has_more: false, data: [{ amount: 28500, currency: 'krw', proration: true }] });
		}
		if (address.pathname.endsWith('/invoices')) {
			const isTheSecondPage = address.searchParams.get('starting_after') === 'in_newest';
			return Response.json({ data: [stripeInvoice(isTheSecondPage ? 'in_oldest' : 'in_newest')], has_more: !isTheSecondPage });
		}
		return Response.json({ currency: 'krw', default_payment_method: 'pm_sample' });
	};
}

async function theCompanySubscribes(): Promise<void> {
	const { error } = await client
		.from('company')
		.update({ stripe_customer_id: `cus_${slug}`, stripe_subscription_id: `sub_${slug}` })
		.eq('id', companyID);
	if (error) throw new Error(error.message);
}

describe('what a company that never paid is told', () => {
	test('is no invoice, nothing unbilled and no top-up, without asking Stripe', async () => {
		expect(resultOf<InvoicePage>(await asAdmin('company_invoice_list', {}, environment))).toEqual({
			invoices: [],
			unbilledSeats: { amount: 0, currency: null }
		});
		expect(resultOf<object>(await asAdmin('company_top_up_get', {}, environment))).toEqual({
			setting: null,
			currency: null,
			offers: [],
			latestTopUp: null
		});
	});
});

describe('the billing of a company that pays', () => {
	beforeAll(theCompanySubscribes);

	test('is refused to a colleague before Stripe is asked', async () => {
		const asked: string[] = [];
		await whileAnswering(stripeOfTheCompany(asked), async () => {
			expect(refusalOf(await asSample('company_invoice_list'))).toMatchObject({ status: 403, errorCode: 'administrator_only' });
			expect(refusalOf(await asSample('company_top_up_get'))).toMatchObject({ status: 403, errorCode: 'administrator_only' });
		});
		expect(asked).toEqual([]);
	});

	test('answers its invoices page by page, and what is unbilled once', async () => {
		await whileAnswering(stripeOfTheCompany(), async () => {
			const first = resultOf<InvoicePage>(await asAdmin('company_invoice_list', { limit: 1 }));
			expect(first.invoices[0]).toEqual({
				id: 'in_newest',
				issuedAt: '2026-11-06T21:20:00.000Z',
				description: '2 × InternKim seat',
				amount: 40000,
				currency: 'krw',
				status: 'paid',
				receiptURL: 'https://invoice.stripe.example.test/in_newest'
			});
			expect(first.unbilledSeats).toEqual({ amount: 28500, currency: 'krw' });

			const second = resultOf<InvoicePage>(await asAdmin('company_invoice_list', { limit: 1, cursor: first.nextCursor }));
			expect(second.invoices.map((invoice) => invoice.id)).toEqual(['in_oldest']);
			expect(second).not.toHaveProperty('unbilledSeats');
			expect(second).not.toHaveProperty('nextCursor');
		});
	});

	test('takes no cursor but one it gave', async () => {
		const refused = refusalOf(await asAdmin('company_invoice_list', { cursor: 'in_1&customer=cus_other' }));
		expect(refused.status).toBe(400);
	});

	test('says so when Stripe is not configured or does not answer', async () => {
		expect((await asAdmin('company_invoice_list', {}, environment)).status).toBe(502);
		const isDown = (request: Request) =>
			new URL(request.url).hostname === 'api.stripe.com' ? Response.json({ error: {} }, { status: 500 }) : undefined;
		await whileAnswering(isDown, async () => {
			expect((await asAdmin('company_invoice_list')).status).toBe(502);
			expect((await asAdmin('company_top_up_get')).status).toBe(502);
		});
	});

	test('answers the automatic top-up with what may be chosen, and only reads', async () => {
		const { error } = await client.rpc('company_credit_top_up_configured', {
			target_company: companyID,
			is_enabled: true,
			threshold: 3000,
			charged_amount: 30000
		});
		expect(error).toBeNull();
		const asked: string[] = [];
		await whileAnswering(stripeOfTheCompany(asked), async () => {
			expect(resultOf<object>(await asAdmin('company_top_up_get'))).toEqual({
				setting: { enabled: true, thresholdCredits: 3000, amount: 30000 },
				currency: 'krw',
				offers: [10000, 30000, 50000, 100000].map((amount) => ({ amount, credits: amount * 2 })),
				latestTopUp: null
			});
		});
		expect(asked.every((request) => request.startsWith('GET '))).toBe(true);
	});
});
