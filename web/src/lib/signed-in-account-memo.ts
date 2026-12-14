import type { SignedInMember } from '$lib/supabase-session';
import { createPersistentCache } from '$lib/cache/persistent-cache';
import { invalidateMessengerCacheScope } from '$lib/messenger/cache-scope';
import { forgetEveryCachedRead } from '$lib/cached-read.svelte';
import { isMemberRole } from '$lib/member-vocabulary';

type RememberedLookup<Value> = { accountID: string; value: Promise<Value> };

class AccountMemo<Value> {
	#remembered: RememberedLookup<Value> | null = null;
	readonly #isWorthKeeping: (value: Value) => boolean;

	constructor(isWorthKeeping: (value: Value) => boolean) {
		this.#isWorthKeeping = isWorthKeeping;
	}

	of(accountID: string, lookUp: () => Promise<Value>): Promise<Value> {
		if (this.#remembered?.accountID === accountID) return this.#remembered.value;
		const lookup = { accountID, value: lookUp() };
		this.#remembered = lookup;
		lookup.value.then(
			(value) => {
				if (!this.#isWorthKeeping(value)) this.#forgetLookup(lookup);
			},
			() => this.#forgetLookup(lookup)
		);
		return lookup.value;
	}

	remember(accountID: string, value: Value): void {
		if (!this.#isWorthKeeping(value)) return;
		this.#remembered = { accountID, value: Promise.resolve(value) };
	}

	forget(): void {
		this.#remembered = null;
	}

	#forgetLookup(lookup: RememberedLookup<Value>): void {
		if (this.#remembered === lookup) this.#remembered = null;
	}
}

export const companyMembership = new AccountMemo<boolean>((belongs) => belongs);
export const signedInMember = new AccountMemo<SignedInMember>((member) => member.memberID !== '');

const persistedMembers = createPersistentCache<SignedInMember>({
	storagePrefix: 'internkim.signed-in-member.v1.',
	maxEntries: 4,
	ttlMs: 30 * 24 * 60 * 60 * 1000,
	clearOnSignOut: false,
	validate(raw): SignedInMember | null {
		if (!raw || typeof raw !== 'object') return null;
		const record = raw as Partial<SignedInMember>;
		if (
			typeof record.memberID !== 'string' ||
			record.memberID === '' ||
			typeof record.companyID !== 'string' ||
			record.companyID === '' ||
			!isMemberRole(record.role) ||
			typeof record.name !== 'string' ||
			typeof record.companySlug !== 'string' ||
			typeof record.companyLocale !== 'string'
		) {
			return null;
		}
		return {
			memberID: record.memberID,
			companyID: record.companyID,
			role: record.role,
			name: record.name,
			companySlug: record.companySlug,
			companyLocale: record.companyLocale
		};
	}
});

export function rememberedPersistedMember(accountID: string): SignedInMember | undefined {
	return persistedMembers.get(accountID);
}

export function rememberPersistedMember(accountID: string, member: SignedInMember): void {
	if (!accountID || !member.memberID || !member.companyID) return;
	persistedMembers.set(accountID, member);
}

export function forgetPersistedMember(accountID?: string): void {
	if (accountID) persistedMembers.delete(accountID);
	else persistedMembers.clear();
}

export function forgetSignedInAccount(forgetStoredMessenger = false): void {
	companyMembership.forget();
	signedInMember.forget();
	persistedMembers.clear();
	invalidateMessengerCacheScope(forgetStoredMessenger);
	if (forgetStoredMessenger) forgetEveryCachedRead();
}
