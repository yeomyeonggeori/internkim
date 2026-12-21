import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { StripeEventRefused, type StripeEventOutcome, type StripeLookups, type UnitAmountOfPrice } from './stripe-event-contract';
import { failureOfBillingWrite } from './stripe-billing-refusals';
import { applyRefundedCharge } from './stripe-refund-events';
import { creditsOfAddedSeats } from './stripe-seat-credits';
import { companyMetadata, creditsPaidFor, paidInvoice } from './stripe-subscription-invoice';
import { applyFailedTopUp, applyPaidTopUp, isTopUpInvoice } from './stripe-top-up-events';
import type { TopUpRates } from './top-up-rates';

const periodOpeningReasons = new Set(['subscription_create', 'subscription_cycle']);

const namedCompany = z.object({ company_id: z.string() });

const invoiceNamingACompany = z.object({
	parent: z.object({ subscription_details: z.object({ metadata: namedCompany }) })
});

const subscriptionNamingACompany = z.object({ metadata: namedCompany });

const subscription = z.object({
	id: z.string(),
	customer: z.string(),
	status: z.string(),
	metadata: companyMetadata
});

const stripeEvent = z.object({
	id: z.string(),
	type: z.string(),
	created: z.number().int(),
	data: z.object({ object: z.unknown(), previous_attributes: z.unknown().optional() })
});

export async function applyStripeEvent(
	client: SupabaseClient,
	payload: unknown,
	lookups: StripeLookups,
	topUpRates: TopUpRates
): Promise<StripeEventOutcome> {
	const event = stripeEvent.safeParse(payload);
	if (!event.success) throw new StripeEventRefused('the body is not a Stripe event');
	if (isTopUpInvoice(event.data.data.object)) return applyTopUpEvent(client, event.data, topUpRates);
	if (event.data.type === 'invoice.paid') return applyPaidInvoice(client, event.data.id, event.data.data.object, lookups.unitAmountOfPrice);
	if (event.data.type === 'charge.refunded') return applyRefundedCharge(client, event.data, lookups, topUpRates);
	if (event.data.type.startsWith('customer.subscription.')) {
		return applySubscriptionChange(client, event.data, event.data.data.object, event.data.data.previous_attributes);
	}
	return 'ignored';
}

async function applyTopUpEvent(
	client: SupabaseClient,
	event: { id: string; type: string; data: { object: unknown } },
	topUpRates: TopUpRates
): Promise<StripeEventOutcome> {
	if (event.type === 'invoice.paid') {
		await applyPaidTopUp(client, event.id, event.data.object, topUpRates);
		return 'applied';
	}
	if (event.type === 'invoice.payment_failed') {
		await applyFailedTopUp(client, event.id, event.data.object);
		return 'applied';
	}
	return 'ignored';
}

async function applyPaidInvoice(
	client: SupabaseClient,
	eventID: string,
	object: unknown,
	unitAmountOfPrice: UnitAmountOfPrice
): Promise<StripeEventOutcome> {
	if (!invoiceNamingACompany.safeParse(object).success) return 'ignored';
	const invoice = paidInvoice.safeParse(object);
	if (!invoice.success) throw new StripeEventRefused(`paid invoice ${eventID}: ${z.prettifyError(invoice.error)}`);
	const details = invoice.data.parent.subscription_details;
	const { error } = await client.rpc('company_subscription_invoice_paid', {
		target_company: details.metadata.company_id,
		target_event: eventID,
		target_customer: invoice.data.customer,
		target_subscription: details.subscription,
		granted_credits: await creditsPaidFor(invoice.data.lines.data, unitAmountOfPrice),
		opens_period: periodOpeningReasons.has(invoice.data.billing_reason ?? ''),
		period_ends_at: new Date(latestPeriodEnd(invoice.data.lines.data) * 1000).toISOString()
	});
	if (error) {
		throw await failureOfBillingWrite(
			client,
			{ subject: `paid invoice ${eventID}`, company: details.metadata.company_id, customer: invoice.data.customer, subscription: details.subscription },
			error
		);
	}
	return 'applied';
}

async function applySubscriptionChange(
	client: SupabaseClient,
	event: { id: string; created: number },
	object: unknown,
	previousAttributes: unknown
): Promise<StripeEventOutcome> {
	if (!subscriptionNamingACompany.safeParse(object).success) return 'ignored';
	const changed = subscription.safeParse(object);
	if (!changed.success) throw new StripeEventRefused(`subscription event ${event.id}: ${z.prettifyError(changed.error)}`);
	const holder = { company: changed.data.metadata.company_id, customer: changed.data.customer, subscription: changed.data.id };
	const { error } = await client.rpc('company_subscription_changed', {
		target_company: holder.company,
		target_customer: holder.customer,
		target_subscription: holder.subscription,
		target_status: changed.data.status,
		status_at: new Date(event.created * 1000).toISOString()
	});
	if (error) throw await failureOfBillingWrite(client, { subject: `subscription ${holder.subscription}`, ...holder }, error);

	const addedSeats = creditsOfAddedSeats(object, previousAttributes, event.created);
	if (!addedSeats) return 'applied';
	const { error: grantError } = await client.rpc('company_subscription_invoice_paid', {
		target_company: holder.company,
		target_event: event.id,
		target_customer: holder.customer,
		target_subscription: holder.subscription,
		granted_credits: addedSeats.credits,
		opens_period: false,
		period_ends_at: addedSeats.periodEndsAt
	});
	if (grantError) throw await failureOfBillingWrite(client, { subject: `seats added by ${event.id}`, ...holder }, grantError);
	return 'applied';
}

function latestPeriodEnd(lines: { period: { end: number } }[]): number {
	return Math.max(...lines.map((line) => line.period.end));
}
