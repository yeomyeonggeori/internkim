import { billingAdminOf } from '$lib/server/stripe-billing-admin';
import { unbilledSeatChargesOf } from '$lib/server/stripe-unbilled-seats';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, platform }) => {
	const admin = await billingAdminOf(request, platform?.env, 'only an admin reads what is not billed yet');
	if (!admin.customerID) return json({ amount: 0, currency: null });
	const unbilled = await unbilledSeatChargesOf(admin.secretKey, admin.customerID);
	return json({ amount: unbilled.amount, currency: unbilled.currency });
};
