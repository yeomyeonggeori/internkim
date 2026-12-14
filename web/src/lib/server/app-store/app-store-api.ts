import { decodeJwt, importPKCS8, SignJWT } from 'jose';
import { z } from 'zod';
import { appStoreBundleID } from '$lib/company/app-store-products';

export type AppStoreCredentials = { issuerID: string; keyID: string; privateKey: string };

export const appStoreTransactionSchema = z.object({
	transactionId: z.string(),
	originalTransactionId: z.string(),
	bundleId: z.string(),
	productId: z.string(),
	appAccountToken: z.string().optional(),
	purchaseDate: z.number(),
	expiresDate: z.number().optional(),
	revocationDate: z.number().optional()
});

export type AppStoreTransaction = z.infer<typeof appStoreTransactionSchema>;

export const appStoreSubscriptionStatuses = { active: 1, expired: 2, billingRetry: 3, gracePeriod: 4, revoked: 5 } as const;

export type AppStoreSubscriptionState = { status: number; latest: AppStoreTransaction };

export type AppStoreLookups = {
	transaction(transactionID: string): Promise<AppStoreTransaction>;
	subscriptionState(originalTransactionID: string): Promise<AppStoreSubscriptionState>;
};

const appStoreHosts = ['https://api.storekit.itunes.apple.com', 'https://api.storekit-sandbox.itunes.apple.com'];
const statusesTheSandboxMayAnswer = new Set([401, 404]);

const transactionInfoResponse = z.object({ signedTransactionInfo: z.string() });

const subscriptionStatusResponse = z.object({
	data: z.array(
		z.object({
			lastTransactions: z.array(
				z.object({ status: z.number(), originalTransactionId: z.string(), signedTransactionInfo: z.string() })
			)
		})
	)
});

export class AppStoreRefusal extends Error {
	constructor(
		message: string,
		readonly status: number
	) {
		super(message);
		this.name = 'AppStoreRefusal';
	}
}

export function transactionOfSignedInfo(signedTransactionInfo: string): AppStoreTransaction {
	return appStoreTransactionSchema.parse(decodeJwt(signedTransactionInfo));
}

async function bearerTokenOf(credentials: AppStoreCredentials): Promise<string> {
	const signingKey = await importPKCS8(credentials.privateKey, 'ES256');
	return new SignJWT({ bid: appStoreBundleID })
		.setProtectedHeader({ alg: 'ES256', kid: credentials.keyID, typ: 'JWT' })
		.setIssuer(credentials.issuerID)
		.setIssuedAt()
		.setExpirationTime('5m')
		.setAudience('appstoreconnect-v1')
		.sign(signingKey);
}

async function askAppStore(credentials: AppStoreCredentials, path: string): Promise<unknown> {
	const authorization = `Bearer ${await bearerTokenOf(credentials)}`;
	for (const host of appStoreHosts) {
		const response = await fetch(`${host}${path}`, { headers: { authorization } });
		const isLastHost = host === appStoreHosts[appStoreHosts.length - 1];
		if (statusesTheSandboxMayAnswer.has(response.status) && !isLastHost) continue;
		const body: unknown = await response.json().catch(() => null);
		if (!response.ok) {
			throw new AppStoreRefusal(`the App Store refused GET ${path}: ${response.status} ${JSON.stringify(body)}`, response.status);
		}
		return body;
	}
	throw new AppStoreRefusal(`the App Store holds nothing at ${path}`, 404);
}

export function appStoreLookups(credentials: AppStoreCredentials): AppStoreLookups {
	return {
		async transaction(transactionID) {
			const answer = transactionInfoResponse.parse(
				await askAppStore(credentials, `/inApps/v1/transactions/${encodeURIComponent(transactionID)}`)
			);
			return transactionOfSignedInfo(answer.signedTransactionInfo);
		},
		async subscriptionState(originalTransactionID) {
			const answer = subscriptionStatusResponse.parse(
				await askAppStore(credentials, `/inApps/v1/subscriptions/${encodeURIComponent(originalTransactionID)}`)
			);
			const item = answer.data
				.flatMap((group) => group.lastTransactions)
				.find((last) => last.originalTransactionId === originalTransactionID);
			if (!item) throw new AppStoreRefusal(`the App Store holds no subscription ${originalTransactionID}`, 404);
			return { status: item.status, latest: transactionOfSignedInfo(item.signedTransactionInfo) };
		}
	};
}

export function appStoreCredentialsOf(environment: Record<string, string | undefined>): AppStoreCredentials | null {
	const issuerID = environment.APP_STORE_ISSUER_ID ?? '';
	const keyID = environment.APP_STORE_KEY_ID ?? '';
	const privateKey = environment.APP_STORE_PRIVATE_KEY ?? '';
	if (!issuerID || !keyID || !privateKey) return null;
	return { issuerID, keyID, privateKey };
}
