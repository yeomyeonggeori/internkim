import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { askStripe } from './stripe-api';
import { unbilledSeatChargesOf } from './stripe-unbilled-seats';

export type SeatsOutcome = 'unsubscribed' | 'unchanged' | 'added' | 'removed';

const subscribedCompany = z.object({ stripe_subscription_id: z.string().nullable() });

const subscription = z.object({
	status: z.string(),
	customer: z.string(),
	items: z.object({
		data: z
			.array(z.object({ id: z.string(), quantity: z.number().int(), price: z.object({ unit_amount: z.number().int().nullable() }) }))
			.length(1)
	})
});

export const unbilledSeatMonthsInvoicedAtOnce = 10;

const subscriptionsThatBill = new Set(['active', 'past_due', 'trialing']);

export async function billedSeatsOf(client: SupabaseClient, companyID: string): Promise<number> {
	const { data, error } = await client.rpc('company_billed_seats', { target_company: companyID });
	if (error) throw new Error(`counting the billed seats of company ${companyID}: ${error.message}`);
	return z.number().int().parse(data);
}

export async function followSeats(
	client: SupabaseClient,
	secretKey: string,
	companyID: string,
	{ isDryRun = false }: { isDryRun?: boolean } = {}
): Promise<SeatsOutcome> {
	const subscriptionID = await subscriptionOf(client, companyID);
	if (!subscriptionID) return 'unsubscribed';

	const current = subscription.parse(await askStripe(secretKey, 'GET', `/subscriptions/${subscriptionID}`));
	if (!subscriptionsThatBill.has(current.status)) return 'unsubscribed';

	const [item] = current.items.data;
	const seats = await billedSeatsOf(client, companyID);
	if (seats === item.quantity) return 'unchanged';

	const added = seats > item.quantity;
	if (isDryRun) return added ? 'added' : 'removed';
	await askStripe(
		secretKey,
		'POST',
		`/subscriptions/${subscriptionID}`,
		new URLSearchParams({
			'items[0][id]': item.id,
			'items[0][quantity]': String(seats),
			proration_behavior: added ? await prorationOfAddedSeats(secretKey, current.customer, item.price.unit_amount) : 'none'
		})
	);
	return added ? 'added' : 'removed';
}

async function prorationOfAddedSeats(
	secretKey: string,
	customerID: string,
	seatAmount: number | null
): Promise<'create_prorations' | 'always_invoice'> {
	if (seatAmount === null) return 'create_prorations';
	const unbilled = await unbilledSeatChargesOf(secretKey, customerID);
	const owesTooMuchToWait = !unbilled.isComplete || unbilled.amount >= unbilledSeatMonthsInvoicedAtOnce * seatAmount;
	return owesTooMuchToWait ? 'always_invoice' : 'create_prorations';
}

async function subscriptionOf(client: SupabaseClient, companyID: string): Promise<string | null> {
	const { data, error } = await client.from('company').select('stripe_subscription_id').eq('id', companyID).maybeSingle();
	if (error) throw new Error(`reading the subscription of company ${companyID}: ${error.message}`);
	if (!data) return null;
	return subscribedCompany.parse(data).stripe_subscription_id;
}
