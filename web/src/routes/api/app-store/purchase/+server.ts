import { environmentOfPlatform } from '$lib/server/agent-request';
import { adminCallerOf, asMember, controlPlane, planeCredentialsOf } from '$lib/server/control-plane';
import { signedInAccessTokenOf } from '$lib/server/member-request';
import { AppStoreRefusal, appStoreCredentialsOf, appStoreLookups } from '$lib/server/app-store/app-store-api';
import {
	AppStoreTransactionRefused,
	CompanyPaysElsewhere,
	companyOfTransaction,
	creditPacksAt,
	settleAppStoreTransaction
} from '$lib/server/app-store/app-store-settlement';
import { topUpRatesOf } from '$lib/server/top-up-rates';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const purchaseRequest = z.strictObject({ transactionID: z.string().regex(/^[0-9]+$/) });

export const GET: RequestHandler = async ({ request, platform }) => {
	const environment = environmentOfPlatform(platform?.env);
	const plane = planeCredentialsOf(environment);
	if (!plane) error(500, 'the central plane is not configured');
	const accessToken = await signedInAccessTokenOf(request, plane);
	const caller = await adminCallerOf(asMember(plane, accessToken));
	if (!caller) error(403, 'only an admin pays for the company');
	return json({ accountToken: caller.companyID, packCredits: creditPacksAt(topUpRatesOf(environment.STRIPE_TOP_UP_RATES)) ?? {} });
};

export const POST: RequestHandler = async ({ request, platform }) => {
	const environment = environmentOfPlatform(platform?.env);
	const plane = planeCredentialsOf(environment);
	if (!plane) error(500, 'the central plane is not configured');
	const credentials = appStoreCredentialsOf(environment);
	const packs = creditPacksAt(topUpRatesOf(environment.STRIPE_TOP_UP_RATES));
	if (!credentials || !packs) error(503, 'App Store billing is not configured');

	const accessToken = await signedInAccessTokenOf(request, plane);
	const caller = await adminCallerOf(asMember(plane, accessToken));
	if (!caller) error(403, 'only an admin pays for the company');

	const asked = purchaseRequest.safeParse(await request.json().catch(() => null));
	if (!asked.success) error(400, 'send the transactionID StoreKit returned');

	const lookups = appStoreLookups(credentials);
	try {
		const transaction = await lookups.transaction(asked.data.transactionID);
		if (companyOfTransaction(transaction) !== caller.companyID.toLowerCase()) {
			error(403, 'this purchase was made for another company');
		}
		const outcome = await settleAppStoreTransaction(controlPlane(plane), transaction, lookups, packs);
		return json({ outcome });
	} catch (caughtError) {
		if (caughtError instanceof CompanyPaysElsewhere) error(409, caughtError.message);
		if (caughtError instanceof AppStoreTransactionRefused) error(400, caughtError.message);
		if (caughtError instanceof AppStoreRefusal && caughtError.status === 404) error(404, caughtError.message);
		throw caughtError;
	}
};
