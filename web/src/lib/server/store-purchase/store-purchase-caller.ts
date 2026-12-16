import { error, json } from '@sveltejs/kit';
import { adminCallerOf, asMember, planeCredentialsOf, type PlaneCredentials } from '../control-plane';
import { signedInAccessTokenOf } from '../member-request';
import { topUpRatesOf } from '../top-up-rates';
import { creditPacksAt } from './store-purchase-record';

export async function companyOfThePayingAdmin(request: Request, plane: PlaneCredentials): Promise<string> {
	const accessToken = await signedInAccessTokenOf(request, plane);
	const caller = await adminCallerOf(asMember(plane, accessToken));
	if (!caller) error(403, 'only an admin pays for the company');
	return caller.companyID.toLowerCase();
}

export async function storePurchaseAccountAnswer(request: Request, environment: Record<string, string | undefined>): Promise<Response> {
	const plane = planeCredentialsOf(environment);
	if (!plane) error(500, 'the central plane is not configured');
	const companyID = await companyOfThePayingAdmin(request, plane);
	return json({ accountToken: companyID, packCredits: creditPacksAt(topUpRatesOf(environment.STRIPE_TOP_UP_RATES)) ?? {} });
}
