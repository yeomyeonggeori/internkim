import { z } from 'zod';
import type { Environment } from './agent-request';

const httpsAddress = z.url({ protocol: /^https$/ });

const sharedOAuthClientsSchema = z.array(
	z.strictObject({
		clientID: z.string().min(1),
		clientSecret: z.string().min(1),
		tokenEndpoint: httpsAddress,
		revocationEndpoint: httpsAddress.optional()
	})
);

export type SharedOAuthClient = z.infer<typeof sharedOAuthClientsSchema>[number];

export type PublishedOAuthClient = Omit<SharedOAuthClient, 'clientSecret'>;

export function sharedOAuthClientsOf(environment: Environment): SharedOAuthClient[] {
	const held = environment.SHARED_OAUTH_CLIENTS ?? '';
	if (!held) return [];
	const parsed = sharedOAuthClientsSchema.safeParse(jsonOf(held));
	if (!parsed.success) throw new Error(`SHARED_OAUTH_CLIENTS is no list of OAuth clients: ${parsed.error.message}`);
	return parsed.data;
}

export function publishedOAuthClientOf({ clientID, tokenEndpoint, revocationEndpoint }: SharedOAuthClient): PublishedOAuthClient {
	return { clientID, tokenEndpoint, ...(revocationEndpoint ? { revocationEndpoint } : {}) };
}

function jsonOf(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch (failure) {
		if (failure instanceof SyntaxError) return null;
		throw failure;
	}
}
