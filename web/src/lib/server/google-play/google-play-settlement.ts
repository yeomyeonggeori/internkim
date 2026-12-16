import type { SupabaseClient } from '@supabase/supabase-js';
import { seatsOfProduct } from '$lib/company/store-products';
import { subscriptionCreditsPerMember } from '../stripe-subscription-invoice';
import {
	recordStorePurchase,
	StorePurchaseRefused,
	type CreditPacks,
	type StorePurchaseOutcome
} from '../store-purchase/store-purchase-record';
import type { GooglePlayLookups, GooglePlayProductPurchase, GooglePlaySubscription } from './google-play-api';

export type GooglePlayPurchaseKind = 'subscription' | 'product';

export type GooglePlayPurchaseReference = { kind: GooglePlayPurchaseKind; purchaseToken: string };

export type GooglePlayPurchase =
	| { kind: 'subscription'; purchaseToken: string; subscription: GooglePlaySubscription }
	| { kind: 'product'; purchaseToken: string; productPurchase: GooglePlayProductPurchase };

export type GooglePlayOutcome = StorePurchaseOutcome | 'pending';

const googlePlay = 'google_play';

const subscriptionStatesThatPay = new Set(['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD']);

export function purchaseKindOfProduct(productID: string): GooglePlayPurchaseKind {
	return seatsOfProduct(productID) === null ? 'product' : 'subscription';
}

export async function googlePlayPurchaseOf(reference: GooglePlayPurchaseReference, lookups: GooglePlayLookups): Promise<GooglePlayPurchase> {
	if (reference.kind === 'subscription') {
		return { kind: 'subscription', purchaseToken: reference.purchaseToken, subscription: await lookups.subscription(reference.purchaseToken) };
	}
	return { kind: 'product', purchaseToken: reference.purchaseToken, productPurchase: await lookups.productPurchase(reference.purchaseToken) };
}

export function companyOfGooglePlayPurchase(purchase: GooglePlayPurchase): string {
	const accountID =
		purchase.kind === 'subscription'
			? purchase.subscription.externalAccountIdentifiers?.obfuscatedExternalAccountId
			: purchase.productPurchase.obfuscatedExternalAccountId;
	if (!accountID) throw new StorePurchaseRefused(`Google Play purchase ${purchase.purchaseToken} names no company`);
	return accountID.toLowerCase();
}

export async function settleGooglePlayPurchase(
	record: SupabaseClient,
	purchase: GooglePlayPurchase,
	packs: CreditPacks,
	now: Date = new Date()
): Promise<GooglePlayOutcome> {
	const companyID = companyOfGooglePlayPurchase(purchase);
	if (purchase.kind === 'subscription') return settleSubscription(record, companyID, purchase.purchaseToken, purchase.subscription, now);
	return settleProductPurchase(record, companyID, purchase.purchaseToken, purchase.productPurchase, packs);
}

function paysNow(subscription: GooglePlaySubscription, expiryTime: string | undefined, now: Date): boolean {
	if (subscriptionStatesThatPay.has(subscription.subscriptionState)) return true;
	return subscription.subscriptionState === 'SUBSCRIPTION_STATE_CANCELED' && expiryTime !== undefined && Date.parse(expiryTime) > now.getTime();
}

async function settleSubscription(
	record: SupabaseClient,
	companyID: string,
	purchaseToken: string,
	subscription: GooglePlaySubscription,
	now: Date
): Promise<GooglePlayOutcome> {
	const lineItem = subscription.lineItems.find((item) => seatsOfProduct(item.productId) !== null);
	if (!lineItem) throw new StorePurchaseRefused(`Google Play subscription ${purchaseToken} holds no seat subscription`);
	if (paysNow(subscription, lineItem.expiryTime, now)) {
		const seats = seatsOfProduct(lineItem.productId) ?? 0;
		const paidAt = subscription.startTime;
		if (!lineItem.expiryTime || !lineItem.latestSuccessfulOrderId || !paidAt) {
			throw new StorePurchaseRefused(`Google Play subscription ${purchaseToken} pays but names no order, start or expiry`);
		}
		if (subscription.linkedPurchaseToken) {
			await subscriptionChanged(record, companyID, subscription.linkedPurchaseToken, 'canceled', now);
		}
		await recordStorePurchase(record, 'company_store_subscription_paid', {
			target_company: companyID,
			target_store: googlePlay,
			target_subscription: purchaseToken,
			target_transaction: lineItem.latestSuccessfulOrderId,
			subscribed_seats: seats,
			granted_credits: seats * subscriptionCreditsPerMember,
			period_ends_at: new Date(lineItem.expiryTime).toISOString(),
			paid_at: new Date(paidAt).toISOString()
		});
		return 'subscribed';
	}
	const outcome = subscription.subscriptionState === 'SUBSCRIPTION_STATE_ON_HOLD' ? 'past_due' : 'canceled';
	await subscriptionChanged(record, companyID, purchaseToken, outcome, now);
	return outcome;
}

async function subscriptionChanged(
	record: SupabaseClient,
	companyID: string,
	purchaseToken: string,
	status: 'past_due' | 'canceled',
	now: Date
): Promise<void> {
	await recordStorePurchase(record, 'company_store_subscription_changed', {
		target_company: companyID,
		target_store: googlePlay,
		target_subscription: purchaseToken,
		target_status: status,
		status_at: now.toISOString()
	});
}

function isRefunded(productPurchase: GooglePlayProductPurchase): boolean {
	if (productPurchase.purchaseStateContext?.purchaseState === 'CANCELLED') return true;
	return productPurchase.productLineItem.some((item) => {
		const details = item.productOfferDetails;
		if (details?.refundableQuantity === undefined) return false;
		return details.refundableQuantity < (details.quantity ?? 1);
	});
}

async function settleProductPurchase(
	record: SupabaseClient,
	companyID: string,
	purchaseToken: string,
	productPurchase: GooglePlayProductPurchase,
	packs: CreditPacks
): Promise<GooglePlayOutcome> {
	const productID = productPurchase.productLineItem[0]?.productId ?? '';
	const credits = packs[productID];
	if (credits === undefined) {
		throw new StorePurchaseRefused(`product ${productID} of Google Play purchase ${purchaseToken} is no credit pack this server sells`);
	}
	if (isRefunded(productPurchase)) {
		await recordStorePurchase(record, 'company_store_purchase_refunded', {
			target_company: companyID,
			target_store: googlePlay,
			target_transaction: purchaseToken,
			refunded_kind: 'permanent',
			refunded_credits: credits
		});
		return 'refunded';
	}
	if (productPurchase.purchaseStateContext?.purchaseState !== 'PURCHASED') return 'pending';
	await recordStorePurchase(record, 'company_store_credits_bought', {
		target_company: companyID,
		target_store: googlePlay,
		target_transaction: purchaseToken,
		bought_credits: credits
	});
	return 'bought';
}
