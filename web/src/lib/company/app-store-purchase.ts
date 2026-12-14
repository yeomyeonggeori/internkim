import { z } from 'zod';
import { memberAccessToken } from '$lib/public-api-call';
import {
	buyFromTheStore,
	finishStoreTransaction,
	unfinishedStoreTransactions
} from '$lib/native-shell/store-purchase';

export type AppStorePurchaseOutcome = 'settled' | 'cancelled' | 'pending';

const purchasePath = '/api/app-store/purchase';

const accountTokenAnswer = z.object({ accountToken: z.uuid() });
const packCreditsAnswer = z.object({ packCredits: z.record(z.string(), z.number()) });

async function askPurchase(init: RequestInit = {}): Promise<unknown> {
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

async function settle(transactionID: string): Promise<void> {
	await askPurchase({ method: 'POST', body: JSON.stringify({ transactionID }) });
	await finishStoreTransaction(transactionID);
}

export async function buyThroughTheAppStore(productID: string): Promise<AppStorePurchaseOutcome> {
	const { accountToken } = accountTokenAnswer.parse(await askPurchase());
	const purchase = await buyFromTheStore(productID, accountToken);
	if (purchase.outcome !== 'purchased' || !purchase.transactionID) return purchase.outcome === 'pending' ? 'pending' : 'cancelled';
	await settle(purchase.transactionID);
	return 'settled';
}

export async function appStorePackCredits(): Promise<Record<string, number>> {
	return packCreditsAnswer.parse(await askPurchase()).packCredits;
}

export async function settleUnfinishedAppStorePurchases(): Promise<number> {
	const transactionIDs = await unfinishedStoreTransactions();
	for (const transactionID of transactionIDs) await settle(transactionID);
	return transactionIDs.length;
}
