import type { SupabaseClient } from '@supabase/supabase-js';
import { storeAppID, seatsOfProduct } from '$lib/company/store-products';
import { subscriptionCreditsPerMember } from '../stripe-subscription-invoice';
import {
	recordStorePurchase,
	StorePurchaseRefused,
	type CreditPacks,
	type StorePurchaseOutcome
} from '../store-purchase/store-purchase-record';
import { appStoreSubscriptionStatuses, type AppStoreLookups, type AppStoreTransaction } from './app-store-api';

const appStore = 'app_store';

export function companyOfTransaction(transaction: AppStoreTransaction): string {
	if (transaction.bundleId !== storeAppID) {
		throw new StorePurchaseRefused(`transaction ${transaction.transactionId} belongs to ${transaction.bundleId}, not ${storeAppID}`);
	}
	if (!transaction.appAccountToken) {
		throw new StorePurchaseRefused(`transaction ${transaction.transactionId} names no company`);
	}
	return transaction.appAccountToken.toLowerCase();
}

export async function settleAppStoreTransaction(
	record: SupabaseClient,
	transaction: AppStoreTransaction,
	lookups: AppStoreLookups,
	packs: CreditPacks
): Promise<StorePurchaseOutcome> {
	const companyID = companyOfTransaction(transaction);
	if (seatsOfProduct(transaction.productId) !== null) {
		return settleSubscription(record, companyID, transaction.originalTransactionId, lookups);
	}
	const credits = packs[transaction.productId];
	if (credits === undefined) {
		throw new StorePurchaseRefused(`product ${transaction.productId} of transaction ${transaction.transactionId} is no credit pack this server sells`);
	}
	if (transaction.revocationDate !== undefined) {
		await recordStorePurchase(record, 'company_store_purchase_refunded', {
			target_company: companyID,
			target_store: appStore,
			target_transaction: transaction.transactionId,
			refunded_kind: 'permanent',
			refunded_credits: credits
		});
		return 'refunded';
	}
	await recordStorePurchase(record, 'company_store_credits_bought', {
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
): Promise<StorePurchaseOutcome> {
	const { status, latest } = await lookups.subscriptionState(originalTransactionID);
	if (status === appStoreSubscriptionStatuses.active || status === appStoreSubscriptionStatuses.gracePeriod) {
		const seats = seatsOfProduct(latest.productId);
		if (seats === null || latest.expiresDate === undefined) {
			throw new StorePurchaseRefused(`subscription ${originalTransactionID} renews into ${latest.productId}, which is no seat subscription`);
		}
		await recordStorePurchase(record, 'company_store_subscription_paid', {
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
	await recordStorePurchase(record, 'company_store_subscription_changed', {
		target_company: companyID,
		target_store: appStore,
		target_subscription: originalTransactionID,
		target_status: outcome,
		status_at: new Date().toISOString()
	});
	return outcome;
}
