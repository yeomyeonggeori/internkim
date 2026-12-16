import { z } from 'zod';
import { storeAppID } from '$lib/company/store-products';
import type { GooglePlayPurchaseReference } from './google-play-settlement';

const pushBody = z.object({ message: z.object({ data: z.string() }) });

const voidedSubscriptionProductType = 1;

const developerNotification = z.object({
	packageName: z.string(),
	subscriptionNotification: z.object({ purchaseToken: z.string().min(1) }).optional(),
	oneTimeProductNotification: z.object({ purchaseToken: z.string().min(1) }).optional(),
	voidedPurchaseNotification: z.object({ purchaseToken: z.string().min(1), productType: z.number() }).optional()
});

export function purchaseNamedByNotification(body: unknown): GooglePlayPurchaseReference | null {
	const pushed = pushBody.safeParse(body);
	if (!pushed.success) return null;
	const notification = developerNotification.safeParse(jsonOf(textOfBase64(pushed.data.message.data)));
	if (!notification.success || notification.data.packageName !== storeAppID) return null;
	const { subscriptionNotification, oneTimeProductNotification, voidedPurchaseNotification } = notification.data;
	if (subscriptionNotification) return { kind: 'subscription', purchaseToken: subscriptionNotification.purchaseToken };
	if (oneTimeProductNotification) return { kind: 'product', purchaseToken: oneTimeProductNotification.purchaseToken };
	if (voidedPurchaseNotification) {
		const kind = voidedPurchaseNotification.productType === voidedSubscriptionProductType ? 'subscription' : 'product';
		return { kind, purchaseToken: voidedPurchaseNotification.purchaseToken };
	}
	return null;
}

function textOfBase64(encoded: string): string {
	try {
		return new TextDecoder().decode(Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0)));
	} catch (failure) {
		if (failure instanceof DOMException) return '';
		throw failure;
	}
}

function jsonOf(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch (failure) {
		if (failure instanceof SyntaxError) return null;
		throw failure;
	}
}
