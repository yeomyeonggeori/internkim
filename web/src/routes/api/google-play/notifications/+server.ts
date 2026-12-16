import { environmentOfPlatform } from '$lib/server/agent-request';
import { controlPlane } from '$lib/server/control-plane';
import { googlePlayCredentialsOf, googlePlayLookups } from '$lib/server/google-play/google-play-api';
import { purchaseNamedByNotification } from '$lib/server/google-play/google-play-notification';
import { googlePlayPurchaseOf, settleGooglePlayPurchase } from '$lib/server/google-play/google-play-settlement';
import { CompanyPaysElsewhere, creditPacksAt, StorePurchaseRefused } from '$lib/server/store-purchase/store-purchase-record';
import { topUpRatesOf } from '$lib/server/top-up-rates';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, platform }) => {
	const environment = environmentOfPlatform(platform?.env);
	const projectURL = environment.SUPABASE_URL ?? '';
	const serviceRoleKey = environment.SUPABASE_SECRET_KEY ?? '';
	const credentials = googlePlayCredentialsOf(environment);
	const packs = creditPacksAt(topUpRatesOf(environment.STRIPE_TOP_UP_RATES));
	if (!projectURL || !serviceRoleKey || !credentials || !packs) error(503, 'Google Play billing is not configured');

	const reference = purchaseNamedByNotification(await request.json().catch(() => null));
	if (reference === null) return json({ outcome: 'ignored' });

	try {
		const purchase = await googlePlayPurchaseOf(reference, googlePlayLookups(credentials));
		const outcome = await settleGooglePlayPurchase(controlPlane({ projectURL, serviceRoleKey }), purchase, packs);
		return json({ outcome });
	} catch (caughtError) {
		if (caughtError instanceof StorePurchaseRefused || caughtError instanceof CompanyPaysElsewhere) {
			error(400, caughtError.message);
		}
		throw caughtError;
	}
};
