import { afterAll, describe, expect, mock, test } from 'bun:test';
import { isHttpError } from '@sveltejs/kit';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import type { AppStoreLookups, AppStoreSubscriptionState, AppStoreTransaction } from '../../src/lib/server/app-store/app-store-api';
import { transactionNamedByNotification } from '../../src/lib/server/app-store/app-store-notification';
import { settleAppStoreTransaction } from '../../src/lib/server/app-store/app-store-settlement';
import { CompanyPaysElsewhere, creditPacksAt, StorePurchaseRefused } from '../../src/lib/server/store-purchase/store-purchase-record';
import { seatSubscriptionProductID, seatsOfProduct } from '../../src/lib/company/store-products';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const purchaseRoute = await import('../../src/routes/api/app-store/purchase/+server');

const plane = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey
};

const configured = {
	...plane,
	APP_STORE_ISSUER_ID: 'issuer-unused',
	APP_STORE_KEY_ID: 'key-unused',
	APP_STORE_PRIVATE_KEY: 'key-unused',
	STRIPE_TOP_UP_RATES: '{"krw": 2}'
};

const record = controlPlane({ projectURL, serviceRoleKey });
const provisionedCompanies: string[] = [];
const provisionedUsers: string[] = [];
const packs = {
	'ai.intern.kim.credits.10000': 20000,
	'ai.intern.kim.credits.30000': 60000,
	'ai.intern.kim.credits.50000': 100000,
	'ai.intern.kim.credits.100000': 200000
};

async function statusOf(method: 'GET' | 'POST', environment: Record<string, string>, authorization: string, body?: unknown): Promise<number> {
	const request = new Request('https://intern.example.test/api/app-store/purchase', {
		method,
		headers: { authorization },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const handler = method === 'GET' ? purchaseRoute.GET : purchaseRoute.POST;
	try {
		const response = await handler({ request, platform: { env: environment }, url: new URL(request.url) } as unknown as Parameters<typeof handler>[0]);
		return response.status;
	} catch (thrown) {
		if (isHttpError(thrown)) return thrown.status;
		throw thrown;
	}
}

async function signedInCompany(isAdmin: boolean): Promise<{ companyID: string; accessToken: string }> {
	const slug = `app-store-${isAdmin ? 'admin' : 'member'}-${Date.now()}`;
	const email = `${slug}@example.test`;
	const { companyID, adminMemberID } = await provisionCompany(
		record,
		{ name: '샘플회사', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		email
	);
	provisionedCompanies.push(companyID);
	const { data: account, error: accountError } = await record.auth.admin.createUser({ email, email_confirm: true });
	if (accountError || !account.user) throw new Error(`creating ${email}: ${accountError?.message}`);
	provisionedUsers.push(account.user.id);
	await record.from('member').update({ user_id: account.user.id, status: 'active', is_admin: isAdmin }).eq('id', adminMemberID);
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, adminMemberID);
	return { companyID, accessToken: session.accessToken };
}

function transactionOf(companyID: string, fields: Partial<AppStoreTransaction>): AppStoreTransaction {
	return {
		transactionId: '2000000001',
		originalTransactionId: '2000000001',
		bundleId: 'ai.intern.kim',
		productId: seatSubscriptionProductID(3),
		appAccountToken: companyID.toUpperCase(),
		purchaseDate: Date.parse('2026-12-11T00:00:00Z'),
		expiresDate: Date.parse('2027-01-11T00:00:00Z'),
		...fields
	};
}

function lookupsAnswering(state: AppStoreSubscriptionState): AppStoreLookups {
	return {
		transaction: async () => state.latest,
		subscriptionState: async () => state
	};
}

async function billingOf(companyID: string): Promise<Record<string, unknown>> {
	const { data, error } = await record
		.from('company')
		.select('subscription_status, subscription_store, store_subscribed_seats, subscription_credits, permanent_credits')
		.eq('id', companyID)
		.single();
	if (error) throw new Error(error.message);
	return data;
}

function unsigned(claims: Record<string, unknown>): string {
	const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
	return `${part({ alg: 'ES256' })}.${part(claims)}.signature`;
}

describe('the App Store purchase route', () => {
	test('answers 503 while App Store billing is not configured', async () => {
		expect(await statusOf('POST', plane, 'Bearer anything', { transactionID: '1' })).toBe(503);
	});

	test('asks for a sign-in before it reaches the App Store', async () => {
		expect(await statusOf('POST', configured, '', { transactionID: '1' })).toBe(401);
		expect(await statusOf('GET', configured, '')).toBe(401);
	});

	test('lets only an admin pay or learn the account token', async () => {
		const { accessToken } = await signedInCompany(false);
		expect(await statusOf('GET', configured, `Bearer ${accessToken}`)).toBe(403);
		expect(await statusOf('POST', configured, `Bearer ${accessToken}`, { transactionID: '1' })).toBe(403);
	});

	test('tells an admin the account token and the credits each pack buys', async () => {
		const { companyID, accessToken } = await signedInCompany(true);
		const request = new Request('https://intern.example.test/api/app-store/purchase', { headers: { authorization: `Bearer ${accessToken}` } });
		const response = await purchaseRoute.GET({ request, platform: { env: configured }, url: new URL(request.url) } as unknown as Parameters<typeof purchaseRoute.GET>[0]);
		const body: unknown = await response.json();
		expect(body).toEqual({ accountToken: companyID, packCredits: packs });
	});

	test('refuses a body that names no transaction', async () => {
		const { accessToken } = await signedInCompany(true);
		expect(await statusOf('GET', configured, `Bearer ${accessToken}`)).toBe(200);
		expect(await statusOf('POST', configured, `Bearer ${accessToken}`, { transactionID: 'not-a-number' })).toBe(400);
	});
});

describe('settling an App Store transaction', () => {
	test('an active seat subscription grants its seats once', async () => {
		const { companyID } = await signedInCompany(true);
		const latest = transactionOf(companyID, {});
		const lookups = lookupsAnswering({ status: 1, latest });
		expect(await settleAppStoreTransaction(record, latest, lookups, packs)).toBe('subscribed');
		expect(await settleAppStoreTransaction(record, latest, lookups, packs)).toBe('subscribed');
		expect(await billingOf(companyID)).toMatchObject({
			subscription_status: 'active',
			subscription_store: 'app_store',
			store_subscribed_seats: 3,
			subscription_credits: 30000
		});
	});

	test('a lapsed renewal is past due and an expired one is canceled', async () => {
		const { companyID } = await signedInCompany(true);
		const latest = transactionOf(companyID, { transactionId: '2000000011', originalTransactionId: '2000000011' });
		await settleAppStoreTransaction(record, latest, lookupsAnswering({ status: 1, latest }), packs);
		expect(await settleAppStoreTransaction(record, latest, lookupsAnswering({ status: 3, latest }), packs)).toBe('past_due');
		expect(await settleAppStoreTransaction(record, latest, lookupsAnswering({ status: 2, latest }), packs)).toBe('canceled');
		expect(await billingOf(companyID)).toMatchObject({ subscription_status: 'canceled', subscription_credits: 0 });
	});

	test('a credit pack is bought once and taken back when refunded', async () => {
		const { companyID } = await signedInCompany(true);
		const pack = transactionOf(companyID, { transactionId: '2000000021', productId: 'ai.intern.kim.credits.10000', expiresDate: undefined });
		const lookups = lookupsAnswering({ status: 1, latest: pack });
		expect(await settleAppStoreTransaction(record, pack, lookups, packs)).toBe('bought');
		expect(await settleAppStoreTransaction(record, pack, lookups, packs)).toBe('bought');
		expect(await billingOf(companyID)).toMatchObject({ permanent_credits: 20000 });
		const refunded = { ...pack, revocationDate: Date.parse('2026-12-12T00:00:00Z') };
		expect(await settleAppStoreTransaction(record, refunded, lookups, packs)).toBe('refunded');
		expect(await billingOf(companyID)).toMatchObject({ permanent_credits: 0 });
	});

	test('refuses another app, an unnamed company and a product this server does not sell', async () => {
		const { companyID } = await signedInCompany(true);
		const lookups = lookupsAnswering({ status: 1, latest: transactionOf(companyID, {}) });
		const refusals = [
			transactionOf(companyID, { bundleId: 'com.example.other' }),
			transactionOf(companyID, { appAccountToken: undefined }),
			transactionOf(companyID, { productId: 'ai.intern.kim.credits.unknown' })
		];
		for (const transaction of refusals) {
			await expect(settleAppStoreTransaction(record, transaction, lookups, packs)).rejects.toBeInstanceOf(StorePurchaseRefused);
		}
	});

	test('refuses an App Store subscription for a company that pays through Stripe', async () => {
		const { companyID } = await signedInCompany(true);
		const { error } = await record.rpc('company_subscription_changed', {
			target_company: companyID,
			target_customer: `cus_${companyID}`,
			target_subscription: `sub_${companyID}`,
			target_status: 'active',
			status_at: new Date().toISOString()
		});
		if (error) throw new Error(error.message);
		const latest = transactionOf(companyID, { transactionId: '2000000031', originalTransactionId: '2000000031' });
		await expect(settleAppStoreTransaction(record, latest, lookupsAnswering({ status: 1, latest }), packs)).rejects.toBeInstanceOf(CompanyPaysElsewhere);
	});
});

describe('App Store products and notifications', () => {
	test('reads the seats of a seat product and nothing else', () => {
		expect(seatsOfProduct(seatSubscriptionProductID(1))).toBe(1);
		expect(seatsOfProduct(seatSubscriptionProductID(50))).toBe(50);
		expect(seatsOfProduct('ai.intern.kim.seats.51')).toBeNull();
		expect(seatsOfProduct('ai.intern.kim.seats.01')).toBeNull();
		expect(seatsOfProduct('ai.intern.kim.credits.10000')).toBeNull();
	});

	test('prices every credit pack at the web top-up rate for won', () => {
		expect(creditPacksAt(null)).toBeNull();
		expect(creditPacksAt({ krw: 2 })).toEqual(packs);
		expect(creditPacksAt({ usd: 1 })).toBeNull();
	});

	test('takes only the transaction a notification names, to look it up again', () => {
		const signedPayload = unsigned({ notificationType: 'DID_RENEW', data: { signedTransactionInfo: unsigned({ transactionId: '2000000041' }) } });
		expect(transactionNamedByNotification({ signedPayload })).toBe('2000000041');
		expect(transactionNamedByNotification({ signedPayload: unsigned({ notificationType: 'TEST', data: {} }) })).toBeNull();
		expect(transactionNamedByNotification({ signedPayload: 'garbage' })).toBeNull();
		expect(transactionNamedByNotification(null)).toBeNull();
	});
});

afterAll(async () => {
	for (const companyID of provisionedCompanies) await record.from('company').delete().eq('id', companyID);
	for (const userID of provisionedUsers) await record.auth.admin.deleteUser(userID);
});
