import { z } from 'zod';
import { subscriptionCreditsPerMember } from './stripe-subscription-invoice';

export type AddedSeatCredits = { credits: number; periodEndsAt: string };

const period = { current_period_start: z.number().int().optional(), current_period_end: z.number().int().optional() };

const subscriptionWithSeats = z.object({
	status: z.string(),
	...period,
	items: z.object({ data: z.array(z.object({ quantity: z.number().int(), ...period })).length(1) })
});

const earlierSeats = z.object({
	items: z.object({ data: z.array(z.object({ quantity: z.number().int() })).length(1) })
});

const statusesThatGrant = new Set(['active', 'trialing']);

export function creditsOfAddedSeats(subscription: unknown, previousAttributes: unknown, changedAt: number): AddedSeatCredits | null {
	const now = subscriptionWithSeats.safeParse(subscription);
	const before = earlierSeats.safeParse(previousAttributes);
	if (!now.success || !before.success) return null;
	if (!statusesThatGrant.has(now.data.status)) return null;

	const [item] = now.data.items.data;
	const addedSeats = item.quantity - before.data.items.data[0].quantity;
	const periodStart = item.current_period_start ?? now.data.current_period_start;
	const periodEnd = item.current_period_end ?? now.data.current_period_end;
	if (addedSeats <= 0 || periodStart === undefined || periodEnd === undefined || periodEnd <= periodStart) return null;

	const partOfThePeriodLeft = Math.min(1, Math.max(0, (periodEnd - changedAt) / (periodEnd - periodStart)));
	return {
		credits: Math.round(subscriptionCreditsPerMember * addedSeats * partOfThePeriodLeft),
		periodEndsAt: new Date(periodEnd * 1000).toISOString()
	};
}
