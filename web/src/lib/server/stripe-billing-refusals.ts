import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { StripeEventRefused } from './stripe-event-contract';

const noSuchCompany = 'P0002';
const alreadyHeld = '23505';

export type BillingWrite = { subject: string; company: string; customer: string; subscription: string };

export async function failureOfBillingWrite(client: SupabaseClient, write: BillingWrite, failure: PostgrestError): Promise<Error> {
	if (failure.code === noSuchCompany) return new StripeEventRefused(`${write.subject}: ${failure.message}`);
	if (failure.code !== alreadyHeld) return new Error(`${write.subject}: ${failure.message}`);
	const holder = await companyHoldingTheBilling(client, write);
	if (!holder) return new Error(`${write.subject}: ${failure.message}`);
	return new StripeEventRefused(
		`${write.subject}: company ${holder} already holds Stripe customer ${write.customer} or subscription ${write.subscription}, ` +
			`so company ${write.company} cannot take it; give company ${write.company} a Stripe customer of its own`
	);
}

async function companyHoldingTheBilling(client: SupabaseClient, write: BillingWrite): Promise<string | null> {
	return (
		(await otherCompanyWhere(client, write, 'stripe_customer_id', write.customer)) ??
		(await otherCompanyWhere(client, write, 'stripe_subscription_id', write.subscription))
	);
}

async function otherCompanyWhere(
	client: SupabaseClient,
	write: BillingWrite,
	column: 'stripe_customer_id' | 'stripe_subscription_id',
	value: string
): Promise<string | null> {
	const { data, error } = await client.from('company').select('id').neq('id', write.company).eq(column, value).maybeSingle<{ id: string }>();
	if (error) throw new Error(`${write.subject}: could not look up which company holds ${column} ${value}: ${error.message}`);
	return data?.id ?? null;
}
