import { environmentOfPlatform } from '$lib/server/agent-request';
import { controlPlane } from '$lib/server/control-plane';
import { appStoreCredentialsOf, appStoreLookups } from '$lib/server/app-store/app-store-api';
import { transactionNamedByNotification } from '$lib/server/app-store/app-store-notification';
import { settleAppStoreTransaction } from '$lib/server/app-store/app-store-settlement';
import { CompanyPaysElsewhere, creditPacksAt, StorePurchaseRefused } from '$lib/server/store-purchase/store-purchase-record';
import { topUpRatesOf } from '$lib/server/top-up-rates';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, platform }) => {
	const environment = environmentOfPlatform(platform?.env);
	const projectURL = environment.SUPABASE_URL ?? '';
	const serviceRoleKey = environment.SUPABASE_SECRET_KEY ?? '';
	const credentials = appStoreCredentialsOf(environment);
	const packs = creditPacksAt(topUpRatesOf(environment.STRIPE_TOP_UP_RATES));
	if (!projectURL || !serviceRoleKey || !credentials || !packs) error(503, 'App Store billing is not configured');

	const transactionID = transactionNamedByNotification(await request.json().catch(() => null));
	if (transactionID === null) return json({ outcome: 'ignored' });

	const lookups = appStoreLookups(credentials);
	try {
		const transaction = await lookups.transaction(transactionID);
		const outcome = await settleAppStoreTransaction(controlPlane({ projectURL, serviceRoleKey }), transaction, lookups, packs);
		return json({ outcome });
	} catch (caughtError) {
		if (caughtError instanceof StorePurchaseRefused || caughtError instanceof CompanyPaysElsewhere) {
			error(400, caughtError.message);
		}
		throw caughtError;
	}
};
