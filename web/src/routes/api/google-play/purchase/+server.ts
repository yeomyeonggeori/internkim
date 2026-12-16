import { environmentOfPlatform } from '$lib/server/agent-request';
import { controlPlane, planeCredentialsOf } from '$lib/server/control-plane';
import { GooglePlayRefusal, googlePlayCredentialsOf, googlePlayLookups } from '$lib/server/google-play/google-play-api';
import {
	companyOfGooglePlayPurchase,
	googlePlayPurchaseOf,
	purchaseKindOfProduct,
	settleGooglePlayPurchase
} from '$lib/server/google-play/google-play-settlement';
import { companyOfThePayingAdmin, storePurchaseAccountAnswer } from '$lib/server/store-purchase/store-purchase-caller';
import { CompanyPaysElsewhere, creditPacksAt, StorePurchaseRefused } from '$lib/server/store-purchase/store-purchase-record';
import { topUpRatesOf } from '$lib/server/top-up-rates';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const purchaseRequest = z.strictObject({ purchaseToken: z.string().min(1), productID: z.string().min(1) });

const statusesGooglePlayAnswersForAnUnknownToken = new Set([400, 404, 410]);

export const GET: RequestHandler = async ({ request, platform }) =>
	storePurchaseAccountAnswer(request, environmentOfPlatform(platform?.env));

export const POST: RequestHandler = async ({ request, platform }) => {
	const environment = environmentOfPlatform(platform?.env);
	const plane = planeCredentialsOf(environment);
	if (!plane) error(500, 'the central plane is not configured');
	const credentials = googlePlayCredentialsOf(environment);
	const packs = creditPacksAt(topUpRatesOf(environment.STRIPE_TOP_UP_RATES));
	if (!credentials || !packs) error(503, 'Google Play billing is not configured');

	const companyID = await companyOfThePayingAdmin(request, plane);

	const asked = purchaseRequest.safeParse(await request.json().catch(() => null));
	if (!asked.success) error(400, 'send the purchaseToken and productID Google Play returned');

	try {
		const purchase = await googlePlayPurchaseOf(
			{ kind: purchaseKindOfProduct(asked.data.productID), purchaseToken: asked.data.purchaseToken },
			googlePlayLookups(credentials)
		);
		if (companyOfGooglePlayPurchase(purchase) !== companyID) {
			error(403, 'this purchase was made for another company');
		}
		const outcome = await settleGooglePlayPurchase(controlPlane(plane), purchase, packs);
		return json({ outcome });
	} catch (caughtError) {
		if (caughtError instanceof CompanyPaysElsewhere) error(409, caughtError.message);
		if (caughtError instanceof StorePurchaseRefused) error(400, caughtError.message);
		if (caughtError instanceof GooglePlayRefusal && statusesGooglePlayAnswersForAnUnknownToken.has(caughtError.status)) {
			error(404, caughtError.message);
		}
		throw caughtError;
	}
};
