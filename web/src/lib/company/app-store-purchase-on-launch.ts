import { settleUnfinishedAppStorePurchases } from '$lib/company/app-store-purchase';
import { sellsThroughTheStore } from '$lib/native-shell/store-purchase';

let settledForEmail = '';

export function settleAppStorePurchasesOnceFor(signedInEmail: string): void {
	if (!signedInEmail || signedInEmail === settledForEmail || !sellsThroughTheStore()) return;
	settledForEmail = signedInEmail;
	settleUnfinishedAppStorePurchases().catch((failure: unknown) =>
		console.warn('unfinished App Store purchases were not settled at launch', failure)
	);
}
