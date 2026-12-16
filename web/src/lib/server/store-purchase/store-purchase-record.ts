import type { SupabaseClient } from '@supabase/supabase-js';
import { creditPackProductIDs } from '$lib/company/store-products';
import { creditTopUpAmounts } from '$lib/company/credit-top-up-amounts';
import { creditsBoughtWith } from '../stripe-top-up';
import type { TopUpRates } from '../top-up-rates';

export type CreditPacks = Record<string, number>;

export type StorePurchaseOutcome = 'subscribed' | 'past_due' | 'canceled' | 'bought' | 'refunded';

export class StorePurchaseRefused extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'StorePurchaseRefused';
	}
}

export class CompanyPaysElsewhere extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'CompanyPaysElsewhere';
	}
}

export function creditPacksAt(rates: TopUpRates | null): CreditPacks | null {
	if (!rates) return null;
	const packs = creditPackProductIDs.flatMap((productID, index) => {
		const credits = creditsBoughtWith(rates, creditTopUpAmounts.krw[index] ?? 0, 'krw');
		return credits === null ? [] : [[productID, credits] as const];
	});
	return packs.length > 0 ? Object.fromEntries(packs) : null;
}

export async function recordStorePurchase(record: SupabaseClient, name: string, parameters: Record<string, unknown>): Promise<void> {
	const { error } = await record.rpc(name, parameters);
	if (!error) return;
	if (error.hint === 'subscription_held_by_stripe' || error.hint === 'subscription_held_by_another_account') {
		throw new CompanyPaysElsewhere(error.message);
	}
	if (error.code === 'P0002') throw new StorePurchaseRefused(error.message);
	throw new Error(`${name} failed for ${JSON.stringify(parameters)}: ${error.code} ${error.message}`);
}
