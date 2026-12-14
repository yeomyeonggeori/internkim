import { z } from 'zod';

export const storePurchasePresenceMarker = '__INTERNKIM_STORE_PURCHASE__';

const storeProducts = z.object({
	products: z.array(z.object({ productID: z.string(), displayName: z.string(), displayPrice: z.string() }))
});

const storePurchase = z.object({
	outcome: z.enum(['purchased', 'cancelled', 'pending']),
	transactionID: z.string().optional()
});

const unfinishedTransactions = z.object({ transactionIDs: z.array(z.string()) });

export type StoreProduct = z.infer<typeof storeProducts>['products'][number];

export type StorePurchase = z.infer<typeof storePurchase>;

export function sellsThroughTheStore(): boolean {
	return typeof window !== 'undefined' && storePurchasePresenceMarker in window;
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

export async function unfinishedStoreTransactions(): Promise<string[]> {
	return unfinishedTransactions.parse(await askTheStore('unfinished')).transactionIDs;
}

export async function showStoreSubscriptions(): Promise<void> {
	await askTheStore('manage_subscriptions');
}
