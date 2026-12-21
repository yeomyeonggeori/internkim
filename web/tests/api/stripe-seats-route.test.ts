import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { SQL } from 'bun';
import { isHttpError } from '@sveltejs/kit';
import { localDatabaseURL } from '../../../supabase/scripts/local-database-url';
import { controlPlane } from '../../src/lib/server/control-plane';
import { unbilledSeatMonthsInvoicedAtOnce } from '../../src/lib/server/stripe-seats';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { POST: followSeats } = await import('../../src/routes/api/stripe/seats/+server');

const plane = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey
};
const configured = { ...plane, STRIPE_SECRET_KEY: 'sk_test_unused' };

const service = controlPlane({ projectURL, serviceRoleKey });
const unsubscribedCompany = '56800000-0000-0000-0000-000000000000';
const subscribedCompany = '56800000-0000-0000-0000-000000000001';
const seatAmount = 1900;
let jobSecret = '';

beforeAll(async () => {
	const database = new SQL(localDatabaseURL);
	const [row] = await database`select decrypted_secret from vault.decrypted_secrets where name = 'scheduled_job_secret'`;
	await database.close();
	jobSecret = row.decrypted_secret;
	const inserted = await service.from('company').insert({
		id: unsubscribedCompany,
		name: 'Seatless Sample',
		slug: 'seatless-sample',
		country: 'KR',
		locale: 'ko',
		timezone: 'Asia/Seoul',
		currency_code: 'KRW'
	});
	if (inserted.error) throw new Error(`founding the sample company: ${inserted.error.message}`);
	await foundSubscribedCompany();
});

async function foundSubscribedCompany(): Promise<void> {
	const founded = await service.from('company').insert({
		id: subscribedCompany,
		name: 'Seated Sample',
		slug: 'seated-sample',
		country: 'KR',
		locale: 'ko',
		timezone: 'Asia/Seoul',
		currency_code: 'KRW'
	});
	if (founded.error) throw new Error(`founding the subscribed company: ${founded.error.message}`);
	const paid = await service.rpc('company_subscription_invoice_paid', {
		target_company: subscribedCompany,
		target_event: `evt_seated_sample_${Date.now()}`,
		target_customer: 'cus_seated_sample',
		target_subscription: 'sub_seated_sample',
		granted_credits: 10_000,
		opens_period: true,
		period_ends_at: '2027-01-31T00:00:00Z'
	});
	if (paid.error) throw new Error(`subscribing the sample company: ${paid.error.message}`);
	const joined = await service.from('member').insert([
		{ company_id: subscribedCompany, email: 'seated-owner@example.com', status: 'active', is_admin: true, name: '이샘플' },
		{ company_id: subscribedCompany, email: 'seated-peer@example.com', status: 'active', is_admin: false, name: '박예시' },
		{ company_id: subscribedCompany, email: 'seated-invited@example.com', status: 'invited', is_admin: false, name: '최견본' }
	]);
	if (joined.error) throw new Error(`seating the sample members: ${joined.error.message}`);
}

afterAll(async () => {
	await service.from('company').delete().in('id', [unsubscribedCompany, subscribedCompany]);
});

type SeatsAskedOfStripe = { quantity: string | null; proration: string | null };

async function seatsAskedOfStripe(unbilledAmount: number): Promise<SeatsAskedOfStripe> {
	const reachTheNetwork = globalThis.fetch;
	const asked: SeatsAskedOfStripe = { quantity: null, proration: null };
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = input instanceof Request ? input.url : String(input);
		if (!url.startsWith('https://api.stripe.com/')) return reachTheNetwork(input, init);
		if (url.includes('/invoiceitems')) {
			return Response.json({ has_more: false, data: [{ amount: unbilledAmount, currency: 'krw', proration: true }] });
		}
		if (init?.method === 'POST') {
			const form = new URLSearchParams(String(init.body));
			asked.quantity = form.get('items[0][quantity]');
			asked.proration = form.get('proration_behavior');
			return Response.json({});
		}
		return Response.json({
			status: 'active',
			customer: 'cus_seated_sample',
			items: { data: [{ id: 'si_seated_sample', quantity: 1, price: { unit_amount: seatAmount } }] }
		});
	}) as typeof fetch;
	try {
		const answer = await answerOfSeats(configured, `Bearer ${jobSecret}`, { company_id: subscribedCompany });
		expect(answer).toEqual({ status: 200, outcome: 'added' });
	} finally {
		globalThis.fetch = reachTheNetwork;
	}
	return asked;
}

async function answerOfSeats(
	environment: Record<string, string>,
	authorization: string,
	body: unknown
): Promise<{ status: number; outcome?: string }> {
	const request = new Request('https://intern.example.test/api/stripe/seats', {
		method: 'POST',
		headers: { authorization, 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	try {
		const response = await followSeats({
			request,
			platform: { env: environment },
			url: new URL(request.url)
		} as unknown as Parameters<typeof followSeats>[0]);
		const answer: { outcome?: string } = await response.json();
		return { status: response.status, outcome: answer.outcome };
	} catch (thrown) {
		if (isHttpError(thrown)) return { status: thrown.status };
		throw thrown;
	}
}

describe('the seats a subscription follows', () => {
	test('answer 503 while Stripe billing is not configured', async () => {
		expect((await answerOfSeats(plane, `Bearer ${jobSecret}`, { company_id: unsubscribedCompany })).status).toBe(503);
	});

	test('are asked for only by the scheduled job secret', async () => {
		expect((await answerOfSeats(configured, '', { company_id: unsubscribedCompany })).status).toBe(401);
		expect((await answerOfSeats(configured, 'Bearer not-the-secret', { company_id: unsubscribedCompany })).status).toBe(403);
	});

	test('refuse an ask that names no company', async () => {
		expect((await answerOfSeats(configured, `Bearer ${jobSecret}`, { company_id: 'nobody' })).status).toBe(400);
	});

	test('leave a company without a subscription alone, before reaching Stripe', async () => {
		expect(await answerOfSeats(configured, `Bearer ${jobSecret}`, { company_id: unsubscribedCompany })).toEqual({
			status: 200,
			outcome: 'unsubscribed'
		});
	});

	test('leave a member who joined partway to the next invoice, counting only who joined', async () => {
		expect(await seatsAskedOfStripe(seatAmount)).toEqual({ quantity: '2', proration: 'create_prorations' });
	});

	test('invoice at once when enough seat-months are already waiting to be billed', async () => {
		expect(await seatsAskedOfStripe(unbilledSeatMonthsInvoicedAtOnce * seatAmount)).toEqual({ quantity: '2', proration: 'always_invoice' });
	});
});
