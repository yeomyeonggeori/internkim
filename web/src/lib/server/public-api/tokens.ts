import { reachesPermission, type PublicAPIPermission } from '$lib/public-api-permission';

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

function outranksTheCaller(caller: { permission: PublicAPIPermission }, held: HeldToken[], name: string): boolean {
	const named = held.find((token) => token.name === name);
	return named !== undefined && !reachesPermission(caller.permission, named.permission);
}

export function issueRefusal(
	caller: { permission: PublicAPIPermission; tokenName: string; isConnectedApp: boolean },
	name: string,
	permission: PublicAPIPermission,
	held: HeldToken[]
): TokenRefusal | null {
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
	if (caller.isConnectedApp && permission === 'delete') {
		return { status: 403, message: 'a connected app may not make a token that deletes, which would outlive the connection; make it in the settings' };
	}
	return null;
}

export function revocationRefusal(
	caller: { permission: PublicAPIPermission; tokenName: string },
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
