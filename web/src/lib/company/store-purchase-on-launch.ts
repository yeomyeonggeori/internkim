import { settleUnfinishedStorePurchases } from '$lib/company/store-purchase';
import { sellsThroughTheStore } from '$lib/native-shell/store-purchase';

let settledForEmail = '';

export function settleStorePurchasesOnceFor(signedInEmail: string): void {
	if (!signedInEmail || signedInEmail === settledForEmail || !sellsThroughTheStore()) return;
	settledForEmail = signedInEmail;
	settleUnfinishedStorePurchases().catch((failure: unknown) =>
		console.warn('unfinished store purchases were not settled at launch', failure)
	);
}
