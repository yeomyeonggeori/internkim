import { z } from 'zod';
import { memberAccessToken } from '$lib/public-api-call';
import {
	buyFromTheStore,
	finishStoreTransaction,
	storeOfTheShell,
	unfinishedStorePurchases,
	type ShellStore,
	type UnfinishedPurchase
} from '$lib/native-shell/store-purchase';

export type StorePurchaseOutcome = 'settled' | 'cancelled' | 'pending' | 'held_by_another_company';

const purchasePathOfStore: Record<ShellStore, string> = {
	app_store: '/api/app-store/purchase',
	google_play: '/api/google-play/purchase'
};

const accountTokenAnswer = z.object({ accountToken: z.uuid() });
const packCreditsAnswer = z.object({ packCredits: z.record(z.string(), z.number()) });
const settlementAnswer = z.object({ outcome: z.string() });

function shellStore(): ShellStore {
	const store = storeOfTheShell();
	if (!store) throw new Error('this app sells nothing through a store');
	return store;
}

async function askPurchase(store: ShellStore, init: RequestInit = {}): Promise<unknown> {
	const purchasePath = purchasePathOfStore[store];
	const response = await fetch(purchasePath, {
		...init,
		headers: { Authorization: `Bearer ${await memberAccessToken()}`, 'Content-Type': 'application/json' }
	});
	const body: unknown = await response.json().catch(() => null);
	if (!response.ok) {
		const message = z.object({ message: z.string() }).safeParse(body);
		throw new Error(message.success ? message.data.message : `${purchasePath} answered ${response.status}`);
	}
	return body;
}

function settlementBody(store: ShellStore, purchase: UnfinishedPurchase): string {
	if (store === 'app_store') return JSON.stringify({ transactionID: purchase.transactionID });
	return JSON.stringify({ purchaseToken: purchase.transactionID, productID: purchase.productID });
}

async function settle(store: ShellStore, purchase: UnfinishedPurchase): Promise<StorePurchaseOutcome> {
	const { outcome } = settlementAnswer.parse(await askPurchase(store, { method: 'POST', body: settlementBody(store, purchase) }));
	if (outcome === 'pending') return 'pending';
	await finishStoreTransaction(purchase.transactionID);
	return 'settled';
}

export async function buyThroughTheStore(productID: string): Promise<StorePurchaseOutcome> {
	const store = shellStore();
	const { accountToken } = accountTokenAnswer.parse(await askPurchase(store));
	const purchase = await buyFromTheStore(productID, accountToken);
	if (purchase.outcome !== 'purchased') return purchase.outcome;
	if (!purchase.transactionID) return 'cancelled';
	return settle(store, { transactionID: purchase.transactionID, productID });
}

export async function storePackCredits(): Promise<Record<string, number>> {
	return packCreditsAnswer.parse(await askPurchase(shellStore())).packCredits;
}

export async function settleUnfinishedStorePurchases(): Promise<number> {
	const store = shellStore();
	const purchases = await unfinishedStorePurchases();
	for (const purchase of purchases) await settle(store, purchase);
	return purchases.length;
}
