import { afterAll, describe, expect, mock, test } from 'bun:test';
import { isHttpError } from '@sveltejs/kit';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import type { GooglePlayProductPurchase, GooglePlaySubscription } from '../../src/lib/server/google-play/google-play-api';
import { purchaseNamedByNotification } from '../../src/lib/server/google-play/google-play-notification';
import { purchaseKindOfProduct, settleGooglePlayPurchase, type GooglePlayPurchase } from '../../src/lib/server/google-play/google-play-settlement';
import { CompanyPaysElsewhere, StorePurchaseRefused } from '../../src/lib/server/store-purchase/store-purchase-record';
import { seatSubscriptionProductID } from '../../src/lib/company/store-products';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const purchaseRoute = await import('../../src/routes/api/google-play/purchase/+server');
const notificationRoute = await import('../../src/routes/api/google-play/notifications/+server');

const plane = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey
};

const configured = {
	...plane,
	GOOGLE_PLAY_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'unused@example.iam.gserviceaccount.com', private_key: 'key-unused' }),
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
const now = new Date('2026-12-15T00:00:00Z');

async function statusOf<RouteEvent>(handler: (event: RouteEvent) => Response | Promise<Response>, method: 'GET' | 'POST', environment: Record<string, string>, authorization: string, body?: unknown): Promise<number> {
	const request = new Request('https://intern.example.test/api/google-play/purchase', {
		method,
		headers: { authorization },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	try {
		const response = await handler({ request, platform: { env: environment }, url: new URL(request.url) } as unknown as RouteEvent);
		return response.status;
	} catch (thrown) {
		if (isHttpError(thrown)) return thrown.status;
		throw thrown;
	}
}

async function signedInCompany(isAdmin: boolean): Promise<{ companyID: string; accessToken: string }> {
	const slug = `google-play-${isAdmin ? 'admin' : 'member'}-${Date.now()}`;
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

function subscriptionOf(companyID: string, purchaseToken: string, fields: Partial<GooglePlaySubscription>, seats = 3): GooglePlayPurchase {
	return {
		kind: 'subscription',
		purchaseToken,
		subscription: {
			subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
			startTime: '2026-12-11T00:00:00Z',
			externalAccountIdentifiers: { obfuscatedExternalAccountId: companyID.toUpperCase() },
			lineItems: [
				{ productId: seatSubscriptionProductID(seats), expiryTime: '2027-01-11T00:00:00Z', latestSuccessfulOrderId: `GPA.${purchaseToken}.0` }
			],
			...fields
		}
	};
}

function packOf(companyID: string, purchaseToken: string, fields: Partial<GooglePlayProductPurchase>): GooglePlayPurchase {
	return {
		kind: 'product',
		purchaseToken,
		productPurchase: {
			orderId: `GPA.${purchaseToken}`,
			obfuscatedExternalAccountId: companyID,
			purchaseStateContext: { purchaseState: 'PURCHASED' },
			productLineItem: [{ productId: 'ai.intern.kim.credits.10000', productOfferDetails: { quantity: 1, refundableQuantity: 1 } }],
			...fields
		}
	};
}

async function billingOf(companyID: string): Promise<Record<string, unknown>> {
	const { data, error } = await record
		.from('company')
		.select('subscription_status, subscription_store, store_subscription_id, store_subscribed_seats, subscription_credits, permanent_credits')
		.eq('id', companyID)
		.single();
	if (error) throw new Error(error.message);
	return data;
}

function pushed(notification: Record<string, unknown>): unknown {
	return { message: { data: Buffer.from(JSON.stringify(notification)).toString('base64'), messageId: '1' }, subscription: 'projects/example/subscriptions/play' };
}

describe('the Google Play purchase route', () => {
	test('answers 503 while Google Play billing is not configured', async () => {
		expect(await statusOf(purchaseRoute.POST, 'POST', plane, 'Bearer anything', { purchaseToken: 'token', productID: 'product' })).toBe(503);
		expect(await statusOf(notificationRoute.POST, 'POST', plane, '', pushed({ packageName: 'ai.intern.kim' }))).toBe(503);
	});

	test('asks for a sign-in before it reaches Google Play', async () => {
		expect(await statusOf(purchaseRoute.POST, 'POST', configured, '', { purchaseToken: 'token', productID: 'product' })).toBe(401);
		expect(await statusOf(purchaseRoute.GET, 'GET', configured, '')).toBe(401);
	});

	test('lets only an admin pay or learn the account token', async () => {
		const { accessToken } = await signedInCompany(false);
		expect(await statusOf(purchaseRoute.GET, 'GET', configured, `Bearer ${accessToken}`)).toBe(403);
		expect(await statusOf(purchaseRoute.POST, 'POST', configured, `Bearer ${accessToken}`, { purchaseToken: 'token', productID: 'product' })).toBe(403);
	});

	test('tells an admin the account token and the credits each pack buys', async () => {
		const { companyID, accessToken } = await signedInCompany(true);
		const request = new Request('https://intern.example.test/api/google-play/purchase', { headers: { authorization: `Bearer ${accessToken}` } });
		const response = await purchaseRoute.GET({ request, platform: { env: configured }, url: new URL(request.url) } as unknown as Parameters<typeof purchaseRoute.GET>[0]);
		const body: unknown = await response.json();
		expect(body).toEqual({ accountToken: companyID, packCredits: packs });
	});

	test('refuses a body that names no purchase token', async () => {
		const { accessToken } = await signedInCompany(true);
		expect(await statusOf(purchaseRoute.POST, 'POST', configured, `Bearer ${accessToken}`, { transactionID: '1' })).toBe(400);
	});

	test('ignores a notification that names no purchase of this app', async () => {
		expect(await statusOf(notificationRoute.POST, 'POST', configured, '', pushed({ packageName: 'ai.intern.kim', testNotification: { version: '1.0' } }))).toBe(200);
	});
});

describe('settling a Google Play purchase', () => {
	test('an active seat subscription grants its seats once', async () => {
		const { companyID } = await signedInCompany(true);
		const purchase = subscriptionOf(companyID, 'token-active', {});
		expect(await settleGooglePlayPurchase(record, purchase, packs, now)).toBe('subscribed');
		expect(await settleGooglePlayPurchase(record, purchase, packs, now)).toBe('subscribed');
		expect(await billingOf(companyID)).toMatchObject({
			subscription_status: 'active',
			subscription_store: 'google_play',
			store_subscription_id: 'token-active',
			store_subscribed_seats: 3,
			subscription_credits: 30000
		});
	});

	test('a canceled subscription pays until it expires, then lapses on hold or ends', async () => {
		const { companyID } = await signedInCompany(true);
		const canceledUntilLater = subscriptionOf(companyID, 'token-lapsing', { subscriptionState: 'SUBSCRIPTION_STATE_CANCELED' });
		expect(await settleGooglePlayPurchase(record, canceledUntilLater, packs, now)).toBe('subscribed');
		const onHold = subscriptionOf(companyID, 'token-lapsing', { subscriptionState: 'SUBSCRIPTION_STATE_ON_HOLD' });
		expect(await settleGooglePlayPurchase(record, onHold, packs, now)).toBe('past_due');
		expect(await billingOf(companyID)).toMatchObject({ subscription_status: 'past_due' });
		const afterExpiry = new Date('2027-01-12T00:00:00Z');
		expect(await settleGooglePlayPurchase(record, canceledUntilLater, packs, afterExpiry)).toBe('canceled');
		expect(await billingOf(companyID)).toMatchObject({ subscription_status: 'canceled', subscription_credits: 0 });
	});

	test('a replacing token cancels the token it links, then pays', async () => {
		const { companyID } = await signedInCompany(true);
		await settleGooglePlayPurchase(record, subscriptionOf(companyID, 'token-before', {}), packs, now);
		const replacing = subscriptionOf(companyID, 'token-after', { linkedPurchaseToken: 'token-before' }, 8);
		expect(await settleGooglePlayPurchase(record, replacing, packs, now)).toBe('subscribed');
		expect(await billingOf(companyID)).toMatchObject({
			subscription_status: 'active',
			store_subscription_id: 'token-after',
			store_subscribed_seats: 8,
			subscription_credits: 80000
		});
	});

	test('a second token without a link is refused while the first pays', async () => {
		const { companyID } = await signedInCompany(true);
		await settleGooglePlayPurchase(record, subscriptionOf(companyID, 'token-first', {}), packs, now);
		await expect(settleGooglePlayPurchase(record, subscriptionOf(companyID, 'token-second', {}), packs, now)).rejects.toBeInstanceOf(CompanyPaysElsewhere);
	});

	test('a credit pack is bought once, waits while pending and is taken back when refunded', async () => {
		const { companyID } = await signedInCompany(true);
		expect(await settleGooglePlayPurchase(record, packOf(companyID, 'pack-pending', { purchaseStateContext: { purchaseState: 'PENDING' } }), packs, now)).toBe('pending');
		const bought = packOf(companyID, 'pack-bought', {});
		expect(await settleGooglePlayPurchase(record, bought, packs, now)).toBe('bought');
		expect(await settleGooglePlayPurchase(record, bought, packs, now)).toBe('bought');
		expect(await billingOf(companyID)).toMatchObject({ permanent_credits: 20000 });
		const refunded = packOf(companyID, 'pack-bought', {
			productLineItem: [{ productId: 'ai.intern.kim.credits.10000', productOfferDetails: { quantity: 1, refundableQuantity: 0 } }]
		});
		expect(await settleGooglePlayPurchase(record, refunded, packs, now)).toBe('refunded');
		expect(await billingOf(companyID)).toMatchObject({ permanent_credits: 0 });
	});

	test('a cancelled pack that was never paid takes nothing', async () => {
		const { companyID } = await signedInCompany(true);
		await settleGooglePlayPurchase(record, packOf(companyID, 'pack-kept', {}), packs, now);
		const neverPaid = packOf(companyID, 'pack-never-paid', { purchaseStateContext: { purchaseState: 'CANCELLED' } });
		expect(await settleGooglePlayPurchase(record, neverPaid, packs, now)).toBe('refunded');
		expect(await billingOf(companyID)).toMatchObject({ permanent_credits: 20000 });
	});

	test('refuses an unnamed company and a product this server does not sell', async () => {
		const { companyID } = await signedInCompany(true);
		const refusals = [
			subscriptionOf(companyID, 'token-unnamed', { externalAccountIdentifiers: undefined }),
			packOf(companyID, 'pack-unknown', { productLineItem: [{ productId: 'ai.intern.kim.credits.unknown' }] })
		];
		for (const purchase of refusals) {
			await expect(settleGooglePlayPurchase(record, purchase, packs, now)).rejects.toBeInstanceOf(StorePurchaseRefused);
		}
	});
});

describe('Google Play notifications', () => {
	test('takes only the purchase a notification names, to look it up again', () => {
		expect(purchaseNamedByNotification(pushed({ packageName: 'ai.intern.kim', subscriptionNotification: { notificationType: 2, purchaseToken: 'token-renewed' } })))
			.toEqual({ kind: 'subscription', purchaseToken: 'token-renewed' });
		expect(purchaseNamedByNotification(pushed({ packageName: 'ai.intern.kim', oneTimeProductNotification: { notificationType: 1, purchaseToken: 'pack-token' } })))
			.toEqual({ kind: 'product', purchaseToken: 'pack-token' });
		expect(purchaseNamedByNotification(pushed({ packageName: 'ai.intern.kim', voidedPurchaseNotification: { purchaseToken: 'voided', productType: 2 } })))
			.toEqual({ kind: 'product', purchaseToken: 'voided' });
		expect(purchaseNamedByNotification(pushed({ packageName: 'ai.intern.kim', testNotification: { version: '1.0' } }))).toBeNull();
		expect(purchaseNamedByNotification(pushed({ packageName: 'com.example.other', subscriptionNotification: { purchaseToken: 'other' } }))).toBeNull();
		expect(purchaseNamedByNotification({ message: { data: 'not base64 json' } })).toBeNull();
		expect(purchaseNamedByNotification(null)).toBeNull();
	});

	test('reads which lookup a product needs from its identifier', () => {
		expect(purchaseKindOfProduct(seatSubscriptionProductID(4))).toBe('subscription');
		expect(purchaseKindOfProduct('ai.intern.kim.credits.10000')).toBe('product');
	});
});

afterAll(async () => {
	for (const companyID of provisionedCompanies) await record.from('company').delete().eq('id', companyID);
	for (const userID of provisionedUsers) await record.auth.admin.deleteUser(userID);
});
