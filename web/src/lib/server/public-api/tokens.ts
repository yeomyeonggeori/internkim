import type { SupabaseClient } from '@supabase/supabase-js';
import { reachesPermission, type PublicAPIPermission } from '$lib/public-api-permission';
import { forgetPersonalAccessToken, personalAccessTokens } from '$lib/server/control-plane';

export const longestTokenName = 64;
const unnamedTokenPrefix = 'pat-';

export function nextUnusedName(held: { name: string }[]): string {
	const taken = new Set(held.map((token) => token.name));
	for (let ordinal = 1; ; ordinal += 1) {
		const name = `${unnamedTokenPrefix}${ordinal}`;
		if (!taken.has(name)) return name;
	}
}

export type TokenRefusal = { status: number; message: string };

type HeldToken = { name: string; permission: PublicAPIPermission };

export type TokenHolder = { permission: PublicAPIPermission; tokenName: string };

export type TokenMaker = TokenHolder & { isConnectedClient: boolean; isAgentSession: boolean; connectionID: string | null };

function isAConnectedApp(caller: TokenMaker): boolean {
	return caller.isConnectedClient && caller.tokenName === '';
}

function outranksTheCaller(caller: { permission: PublicAPIPermission }, held: HeldToken[], name: string): boolean {
	const named = held.find((token) => token.name === name);
	return named !== undefined && !reachesPermission(caller.permission, named.permission);
}

export function issueRefusal(
	caller: TokenMaker,
	name: string,
	permission: PublicAPIPermission,
	held: HeldToken[]
): TokenRefusal | null {
	if (caller.isAgentSession) return { status: 403, message: 'the person makes their own tokens; the agent acting for them may not' };
	if (name.length > longestTokenName) return { status: 400, message: 'that name is too long for a token' };
	if (name === caller.tokenName && name !== '') {
		return { status: 409, message: 'that name belongs to the token making this call' };
	}
	if (!reachesPermission(caller.permission, permission)) {
		return { status: 403, message: `this token may not make one that ${permission}s` };
	}
	if (outranksTheCaller(caller, held, name)) {
		return { status: 403, message: 'that name belongs to a token that may do more than this one, which this one may not replace' };
	}
	if (!isAConnectedApp(caller)) return null;
	if (permission === 'delete') {
		return { status: 403, message: 'a connected app may not make a token that deletes; make it in the settings' };
	}
	if (caller.connectionID === null) {
		return { status: 403, message: 'nobody chose what this app may do, so it may not make a token; choose it under connected apps in the settings' };
	}
	return null;
}

export function revocationRefusal(
	caller: TokenHolder,
	name: string,
	held: HeldToken[]
): TokenRefusal | null {
	if (!name) return { status: 400, message: 'a revocation names the token' };
	if (name === caller.tokenName) {
		return { status: 409, message: 'a token cannot revoke itself; revoke it with the one that replaced it' };
	}
	if (outranksTheCaller(caller, held, name)) {
		return { status: 403, message: 'that token may do more than this one, which may not revoke it' };
	}
	return null;
}

export async function revokedUnlessRefused(
	record: SupabaseClient,
	memberID: string,
	caller: TokenHolder,
	name: string
): Promise<TokenRefusal | null> {
	const refused = revocationRefusal(caller, name, await personalAccessTokens(record, memberID));
	if (refused) return refused;
	if (await forgetPersonalAccessToken(record, memberID, name)) return null;
	return { status: 404, message: 'no token of yours goes by that' };
}
