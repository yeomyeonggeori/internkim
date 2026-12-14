import type { SupabaseClient } from '@supabase/supabase-js';
import { appStoreBundleID, creditPackProductIDs, seatsOfProduct } from '$lib/company/app-store-products';
import { creditTopUpAmounts } from '$lib/company/credit-top-up-amounts';
import { creditsBoughtWith } from '../stripe-top-up';
import type { TopUpRates } from '../top-up-rates';
import { subscriptionCreditsPerMember } from '../stripe-subscription-invoice';
import { appStoreSubscriptionStatuses, type AppStoreLookups, type AppStoreTransaction } from './app-store-api';

export type CreditPacks = Record<string, number>;

export type AppStoreOutcome = 'subscribed' | 'past_due' | 'canceled' | 'bought' | 'refunded';

const appStore = 'app_store';

export class AppStoreTransactionRefused extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'AppStoreTransactionRefused';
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

export function companyOfTransaction(transaction: AppStoreTransaction): string {
	if (transaction.bundleId !== appStoreBundleID) {
		throw new AppStoreTransactionRefused(`transaction ${transaction.transactionId} belongs to ${transaction.bundleId}, not ${appStoreBundleID}`);
	}
	if (!transaction.appAccountToken) {
		throw new AppStoreTransactionRefused(`transaction ${transaction.transactionId} names no company`);
	}
	return transaction.appAccountToken.toLowerCase();
}

export async function settleAppStoreTransaction(
	record: SupabaseClient,
	transaction: AppStoreTransaction,
	lookups: AppStoreLookups,
	packs: CreditPacks
): Promise<AppStoreOutcome> {
	const companyID = companyOfTransaction(transaction);
	if (seatsOfProduct(transaction.productId) !== null) {
		return settleSubscription(record, companyID, transaction.originalTransactionId, lookups);
	}
	const credits = packs[transaction.productId];
	if (credits === undefined) {
		throw new AppStoreTransactionRefused(`product ${transaction.productId} of transaction ${transaction.transactionId} is no credit pack this server sells`);
	}
	if (transaction.revocationDate !== undefined) {
		await callRecord(record, 'company_store_purchase_refunded', {
			target_company: companyID,
			target_store: appStore,
			target_transaction: transaction.transactionId,
			refunded_kind: 'permanent',
			refunded_credits: credits
		});
		return 'refunded';
	}
	await callRecord(record, 'company_store_credits_bought', {
		target_company: companyID,
		target_store: appStore,
		target_transaction: transaction.transactionId,
		bought_credits: credits
	});
	return 'bought';
}

async function settleSubscription(
	record: SupabaseClient,
	companyID: string,
	originalTransactionID: string,
	lookups: AppStoreLookups
): Promise<AppStoreOutcome> {
	const { status, latest } = await lookups.subscriptionState(originalTransactionID);
	if (status === appStoreSubscriptionStatuses.active || status === appStoreSubscriptionStatuses.gracePeriod) {
		const seats = seatsOfProduct(latest.productId);
		if (seats === null || latest.expiresDate === undefined) {
			throw new AppStoreTransactionRefused(`subscription ${originalTransactionID} renews into ${latest.productId}, which is no seat subscription`);
		}
		await callRecord(record, 'company_store_subscription_paid', {
			target_company: companyID,
			target_store: appStore,
			target_subscription: originalTransactionID,
			target_transaction: latest.transactionId,
			subscribed_seats: seats,
			granted_credits: seats * subscriptionCreditsPerMember,
			period_ends_at: new Date(latest.expiresDate).toISOString(),
			paid_at: new Date(latest.purchaseDate).toISOString()
		});
		return 'subscribed';
	}
	const outcome = status === appStoreSubscriptionStatuses.billingRetry ? 'past_due' : 'canceled';
	await callRecord(record, 'company_store_subscription_changed', {
		target_company: companyID,
		target_store: appStore,
		target_subscription: originalTransactionID,
		target_status: outcome,
		status_at: new Date().toISOString()
	});
	return outcome;
}

async function callRecord(record: SupabaseClient, name: string, parameters: Record<string, unknown>): Promise<void> {
	const { error } = await record.rpc(name, parameters);
	if (!error) return;
	if (error.hint === 'subscription_held_by_stripe' || error.hint === 'subscription_held_by_another_account') {
		throw new CompanyPaysElsewhere(error.message);
	}
	if (error.code === 'P0002') throw new AppStoreTransactionRefused(error.message);
	throw new Error(`${name} failed for ${JSON.stringify(parameters)}: ${error.code} ${error.message}`);
}
