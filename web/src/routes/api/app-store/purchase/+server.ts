import { environmentOfPlatform } from '$lib/server/agent-request';
import { controlPlane, planeCredentialsOf } from '$lib/server/control-plane';
import { AppStoreRefusal, appStoreCredentialsOf, appStoreLookups } from '$lib/server/app-store/app-store-api';
import { companyOfTransaction, settleAppStoreTransaction } from '$lib/server/app-store/app-store-settlement';
import { companyOfThePayingAdmin, storePurchaseAccountAnswer } from '$lib/server/store-purchase/store-purchase-caller';
import { CompanyPaysElsewhere, creditPacksAt, StorePurchaseRefused } from '$lib/server/store-purchase/store-purchase-record';
import { topUpRatesOf } from '$lib/server/top-up-rates';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const purchaseRequest = z.strictObject({ transactionID: z.string().regex(/^[0-9]+$/) });

export const GET: RequestHandler = async ({ request, platform }) =>
	storePurchaseAccountAnswer(request, environmentOfPlatform(platform?.env));

export const POST: RequestHandler = async ({ request, platform }) => {
	const environment = environmentOfPlatform(platform?.env);
	const plane = planeCredentialsOf(environment);
	if (!plane) error(500, 'the central plane is not configured');
	const credentials = appStoreCredentialsOf(environment);
	const packs = creditPacksAt(topUpRatesOf(environment.STRIPE_TOP_UP_RATES));
	if (!credentials || !packs) error(503, 'App Store billing is not configured');

	const companyID = await companyOfThePayingAdmin(request, plane);

	const asked = purchaseRequest.safeParse(await request.json().catch(() => null));
	if (!asked.success) error(400, 'send the transactionID StoreKit returned');

	const lookups = appStoreLookups(credentials);
	try {
		const transaction = await lookups.transaction(asked.data.transactionID);
		if (companyOfTransaction(transaction) !== companyID) {
			error(403, 'this purchase was made for another company');
		}
		const outcome = await settleAppStoreTransaction(controlPlane(plane), transaction, lookups, packs);
		return json({ outcome });
	} catch (caughtError) {
		if (caughtError instanceof CompanyPaysElsewhere) error(409, caughtError.message);
		if (caughtError instanceof StorePurchaseRefused) error(400, caughtError.message);
		if (caughtError instanceof AppStoreRefusal && caughtError.status === 404) error(404, caughtError.message);
		throw caughtError;
	}
};
