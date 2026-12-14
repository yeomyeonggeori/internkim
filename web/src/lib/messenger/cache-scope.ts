import { isSupabaseConfigured, projectURL, supabase } from '$lib/supabase';
import { readVerifiedCompanyScope } from '$lib/company-session-scope';

export type MessengerCacheScope = { key: string; generation: number };

export class MessengerScopeMoved extends Error {
	constructor() {
		super('the messenger account changed');
	}
}

let generation = 0;
let active: MessengerCacheScope | null = null;
let token = '';
let project = '';
let accountID = '';
let adopted = false;
let reading: Promise<MessengerCacheScope> | null = null;
let watching = false;
const resets = new Set<() => void>();
const storagePrefix = 'messenger-conversations:';
const messageStoragePrefix = 'messenger-messages:';
const inboxStoragePrefix = 'messenger-inbox:';
const channelOrderStoragePrefix = 'messenger-channel-order:';
const heldMessageStoragePrefix = 'messenger-held-messages:';
const composerDraftStoragePrefix = 'messenger-composer-drafts:';
const verifiedScopeKey = 'messenger-verified-scope';
const storedPrefixes = [
	storagePrefix,
	messageStoragePrefix,
	inboxStoragePrefix,
	channelOrderStoragePrefix,
	heldMessageStoragePrefix,
	composerDraftStoragePrefix,
	'messenger-last-channel:'
];
const storedKeys = ['messenger-conversations', 'messenger-last-channel', verifiedScopeKey];

export function onMessengerCacheReset(reset: () => void): () => void {
	resets.add(reset);
	return () => { resets.delete(reset); };
}

function isStoredMessengerKey(key: string): boolean {
	return storedKeys.includes(key) || storedPrefixes.some((prefix) => key.startsWith(prefix));
}

export function invalidateMessengerCacheScope(forgetStored = false): void {
	reading = null;
	if (!forgetStored) return;
	generation += 1;
	active = null;
	try {
		if (typeof sessionStorage !== 'undefined') {
			for (const key of Object.keys(sessionStorage)) {
				if (isStoredMessengerKey(key)) sessionStorage.removeItem(key);
			}
		}
	} catch { /* Storage can be unavailable while in-memory caches still need clearing. */ }
	try {
		if (typeof localStorage !== 'undefined') {
			for (const key of Object.keys(localStorage)) {
				if (isStoredMessengerKey(key)) localStorage.removeItem(key);
			}
		}
	} catch { /* A storage refusal must not retain the previous account on screen. */ }
	for (const reset of resets) reset();
}

export function forgetStoredMessages(): void {
	try {
		if (typeof localStorage === 'undefined') return;
		for (const key of Object.keys(localStorage)) {
			if (key.startsWith(messageStoragePrefix)) localStorage.removeItem(key);
		}
	} catch (refusal) {
		console.warn('the messenger could not forget the messages it kept on this device', refusal);
	}
}

export function rememberVerifiedScope(key: string): void {
	try {
		if (typeof localStorage !== 'undefined') localStorage.setItem(verifiedScopeKey, key);
	} catch (refusal) {
		console.warn('the messenger could not remember its verified account', refusal);
	}
}

export function rememberedScopeKey(): string {
	try {
		return typeof localStorage === 'undefined' ? '' : localStorage.getItem(verifiedScopeKey) ?? '';
	} catch {
		return '';
	}
}

function isScopeOf(key: string, scopeProjectURL: string, scopeAccountID: string): boolean {
	try {
		const parsed: unknown = JSON.parse(key);
		return Array.isArray(parsed) && parsed[0] === scopeProjectURL && parsed[1] === scopeAccountID;
	} catch {
		return false;
	}
}

export async function adoptRememberedMessengerScope(): Promise<MessengerCacheScope | null> {
	if (!isSupabaseConfigured()) return { key: 'device', generation };
	if (active) return active;
	const remembered = rememberedScopeKey();
	if (!remembered) return null;
	const { data } = await supabase().auth.getSession();
	const sessionAccountID = data.session?.user.id ?? '';
	if (active) return active;
	if (!sessionAccountID || !isScopeOf(remembered, projectURL(), sessionAccountID)) return null;
	active = { key: remembered, generation };
	return active;
}

export function messengerCacheKey(): string {
	return isSupabaseConfigured() ? active?.key ?? '' : 'device';
}

export function isCurrentMessengerScope(scope: MessengerCacheScope): boolean {
	return scope.generation === generation && scope.key === messengerCacheKey();
}

export async function requireCurrentMessengerScope(scope: MessengerCacheScope): Promise<void> {
	if (isSupabaseConfigured()) {
		const { data } = await supabase().auth.getSession();
		if (data.session?.access_token !== token || projectURL() !== project) throw new MessengerScopeMoved();
	}
	if (!isCurrentMessengerScope(scope)) throw new MessengerScopeMoved();
}

export async function messengerCacheScope(): Promise<MessengerCacheScope> {
	if (!isSupabaseConfigured()) return { key: 'device', generation };
	const client = supabase();
	if (!watching) {
		watching = true;
		client.auth.onAuthStateChange((event, session) => {
			const nextToken = session?.access_token ?? '';
			const nextAccount = session?.user.id ?? '';
			const ownerChanged = adopted && accountID !== nextAccount;
			const tokenChanged = token !== nextToken;
			token = nextToken;
			accountID = nextAccount;
			if (ownerChanged || event === 'SIGNED_OUT') invalidateMessengerCacheScope(true);
			else if (adopted && tokenChanged) invalidateMessengerCacheScope();
		});
	}
	const { data } = await client.auth.getSession();
	const nextToken = data.session?.access_token ?? '';
	const nextProject = projectURL();
	const nextAccount = data.session?.user.id ?? '';
	const ownerChanged = adopted && (accountID !== nextAccount || project !== nextProject);
	const tokenChanged = token !== nextToken;
	token = nextToken;
	project = nextProject;
	accountID = nextAccount;
	if (ownerChanged) invalidateMessengerCacheScope(true);
	else if (adopted && tokenChanged) invalidateMessengerCacheScope();
	adopted = true;
	if (!token) throw new Error('sign in first');
	if (reading) return reading;
	const startedGeneration = generation;
	const startedToken = token;
	const attempt = readVerifiedCompanyScope().then(async (scope) => {
		if (!scope || scope.accessToken !== startedToken || token !== startedToken || generation !== startedGeneration || scope.projectURL !== project) {
			throw new MessengerScopeMoved();
		}
		const key = JSON.stringify([scope.projectURL, scope.accountID, scope.companyID]);
		if (active && active.key !== key) {
			generation += 1;
			for (const reset of resets) reset();
		}
		const resolved = { key, generation };
		active = resolved;
		await requireCurrentMessengerScope(resolved);
		rememberVerifiedScope(key);
		return resolved;
	});
	reading = attempt;
	try {
		return await attempt;
	} catch (error) {
		if (reading === attempt) reading = null;
		throw error;
	}
}

export function conversationStorageKey(scope: MessengerCacheScope): string {
	return storagePrefix + scope.key;
}

export function inboxStorageKey(scope: MessengerCacheScope): string {
	return inboxStoragePrefix + scope.key;
}

export function channelOrderStorageKey(scope: MessengerCacheScope): string {
	return channelOrderStoragePrefix + scope.key;
}

export function heldMessageStorageKey(scopeKey: string): string {
	return heldMessageStoragePrefix + scopeKey;
}

export function messageStorageKey(scopeKey: string, channelID: string): string {
	return messageStoragePrefix + JSON.stringify([scopeKey, channelID]);
}

export function composerDraftStorageKey(scopeKey: string, channelID: string, threadRootID: string | undefined): string {
	return composerDraftStoragePrefix + JSON.stringify([scopeKey, channelID, threadRootID ?? '']);
}

export function readerStorageKey(scopeKey: string): string {
	return messageStoragePrefix + JSON.stringify([scopeKey]);
}
