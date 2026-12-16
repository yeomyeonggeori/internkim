import { z } from 'zod';
import type { SubscriptionStore } from '$lib/company/credits-contract';

export const storePurchasePresenceMarker = '__INTERNKIM_STORE_PURCHASE__';

export type ShellStore = SubscriptionStore;

const storeProducts = z.object({
	products: z.array(z.object({ productID: z.string(), displayName: z.string(), displayPrice: z.string() }))
});

const storePurchase = z.object({
	outcome: z.enum(['purchased', 'cancelled', 'pending', 'held_by_another_company']),
	transactionID: z.string().optional()
});

const unfinishedPurchases = z.union([
	z.object({ transactionIDs: z.array(z.string()) }),
	z.object({ purchases: z.array(z.object({ transactionID: z.string(), productID: z.string() })) })
]);

export type StoreProduct = z.infer<typeof storeProducts>['products'][number];

export type StorePurchase = z.infer<typeof storePurchase>;

export type UnfinishedPurchase = { transactionID: string; productID: string | null };

export function storeOfTheShell(): ShellStore | null {
	if (typeof window === 'undefined' || !(storePurchasePresenceMarker in window)) return null;
	const marker: unknown = Reflect.get(window, storePurchasePresenceMarker);
	return marker === 'google_play' ? 'google_play' : 'app_store';
}

export function sellsThroughTheStore(): boolean {
	return storeOfTheShell() !== null;
}

async function askTheStore(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
	const { invoke } = await import('@tauri-apps/api/core');
	return invoke<unknown>(`plugin:store-purchase|${command}`, args);
}

export async function storeProductsOf(productIDs: readonly string[]): Promise<StoreProduct[]> {
	return storeProducts.parse(await askTheStore('products', { productIDs })).products;
}

export async function buyFromTheStore(productID: string, accountToken: string): Promise<StorePurchase> {
	return storePurchase.parse(await askTheStore('purchase', { productID, accountToken }));
}

export async function finishStoreTransaction(transactionID: string): Promise<void> {
	await askTheStore('finish', { transactionID });
}

export async function unfinishedStorePurchases(): Promise<UnfinishedPurchase[]> {
	const answer = unfinishedPurchases.parse(await askTheStore('unfinished'));
	if ('purchases' in answer) return answer.purchases;
	return answer.transactionIDs.map((transactionID) => ({ transactionID, productID: null }));
}

export async function showStoreSubscriptions(): Promise<void> {
	await askTheStore('manage_subscriptions');
}
