import { importPKCS8, SignJWT } from 'jose';
import { z } from 'zod';
import { storeAppID } from '$lib/company/store-products';

export type GooglePlayCredentials = { clientEmail: string; privateKey: string };

const serviceAccount = z.object({ client_email: z.string().min(1), private_key: z.string().min(1) });

export const googlePlaySubscriptionSchema = z.object({
	subscriptionState: z.string(),
	startTime: z.string().optional(),
	linkedPurchaseToken: z.string().optional(),
	externalAccountIdentifiers: z.object({ obfuscatedExternalAccountId: z.string().optional() }).optional(),
	lineItems: z.array(
		z.object({
			productId: z.string(),
			expiryTime: z.string().optional(),
			latestSuccessfulOrderId: z.string().optional()
		})
	)
});

export type GooglePlaySubscription = z.infer<typeof googlePlaySubscriptionSchema>;

export const googlePlayProductPurchaseSchema = z.object({
	orderId: z.string().optional(),
	obfuscatedExternalAccountId: z.string().optional(),
	purchaseStateContext: z.object({ purchaseState: z.string() }).optional(),
	productLineItem: z.array(
		z.object({
			productId: z.string(),
			productOfferDetails: z.object({ quantity: z.number().optional(), refundableQuantity: z.number().optional() }).optional()
		})
	)
});

export type GooglePlayProductPurchase = z.infer<typeof googlePlayProductPurchaseSchema>;

export type GooglePlayLookups = {
	subscription(purchaseToken: string): Promise<GooglePlaySubscription>;
	productPurchase(purchaseToken: string): Promise<GooglePlayProductPurchase>;
};

const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const androidPublisherScope = 'https://www.googleapis.com/auth/androidpublisher';
const purchasesOfTheApp = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${storeAppID}/purchases`;

const tokenResponse = z.object({ access_token: z.string() });

export class GooglePlayRefusal extends Error {
	constructor(
		message: string,
		readonly status: number
	) {
		super(message);
		this.name = 'GooglePlayRefusal';
	}
}

async function accessTokenOf(credentials: GooglePlayCredentials): Promise<string> {
	const signingKey = await importPKCS8(credentials.privateKey, 'RS256');
	const assertion = await new SignJWT({ scope: androidPublisherScope })
		.setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
		.setIssuer(credentials.clientEmail)
		.setAudience(tokenEndpoint)
		.setIssuedAt()
		.setExpirationTime('5m')
		.sign(signingKey);
	const response = await fetch(tokenEndpoint, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
	});
	const body: unknown = await response.json().catch(() => null);
	if (!response.ok) {
		throw new GooglePlayRefusal(`Google refused a token for ${credentials.clientEmail}: ${response.status} ${JSON.stringify(body)}`, response.status);
	}
	return tokenResponse.parse(body).access_token;
}

async function askGooglePlay(credentials: GooglePlayCredentials, path: string): Promise<unknown> {
	const response = await fetch(`${purchasesOfTheApp}${path}`, {
		headers: { authorization: `Bearer ${await accessTokenOf(credentials)}` }
	});
	const body: unknown = await response.json().catch(() => null);
	if (!response.ok) {
		throw new GooglePlayRefusal(`Google Play refused GET ${path}: ${response.status} ${JSON.stringify(body)}`, response.status);
	}
	return body;
}

export function googlePlayLookups(credentials: GooglePlayCredentials): GooglePlayLookups {
	return {
		async subscription(purchaseToken) {
			return googlePlaySubscriptionSchema.parse(
				await askGooglePlay(credentials, `/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`)
			);
		},
		async productPurchase(purchaseToken) {
			return googlePlayProductPurchaseSchema.parse(
				await askGooglePlay(credentials, `/productsv2/tokens/${encodeURIComponent(purchaseToken)}`)
			);
		}
	};
}

export function googlePlayCredentialsOf(environment: Record<string, string | undefined>): GooglePlayCredentials | null {
	const serviceAccountJSON = environment.GOOGLE_PLAY_SERVICE_ACCOUNT ?? '';
	if (!serviceAccountJSON) return null;
	const parsed = serviceAccount.safeParse(jsonOf(serviceAccountJSON));
	if (!parsed.success) throw new Error(`GOOGLE_PLAY_SERVICE_ACCOUNT is no service account key: ${parsed.error.message}`);
	return { clientEmail: parsed.data.client_email, privateKey: parsed.data.private_key };
}

function jsonOf(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch (failure) {
		if (failure instanceof SyntaxError) return null;
		throw failure;
	}
}
