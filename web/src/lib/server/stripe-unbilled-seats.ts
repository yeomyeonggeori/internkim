import { z } from 'zod';
import { askStripe } from './stripe-api';

export type UnbilledSeatCharges = { amount: number; currency: string | null; isComplete: boolean };

const pendingItemsAsked = 100;

const pendingInvoiceItems = z.object({
	has_more: z.boolean(),
	data: z.array(z.object({ amount: z.number().int(), currency: z.string(), proration: z.boolean() }))
});

export async function unbilledSeatChargesOf(secretKey: string, customerID: string): Promise<UnbilledSeatCharges> {
	const query = new URLSearchParams({ customer: customerID, pending: 'true', limit: String(pendingItemsAsked) });
	const pending = pendingInvoiceItems.parse(await askStripe(secretKey, 'GET', `/invoiceitems?${query}`));
	const prorations = pending.data.filter((item) => item.proration);
	return {
		amount: prorations.reduce((sum, item) => sum + item.amount, 0),
		currency: prorations[0]?.currency ?? null,
		isComplete: !pending.has_more
	};
}
