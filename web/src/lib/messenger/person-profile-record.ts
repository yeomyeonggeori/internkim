import { supabaseOrganizationDirectory } from '$lib/organization/supabase-directory';
import type { OrgGroup, UserRecord, UsersResponse } from '$lib/organization/types';
import { invalidateCompanyDirectoryCache } from '$lib/record/person-directory';
import { isSupabaseConfigured } from '$lib/supabase';
import { messengerCacheScope, onMessengerCacheReset, requireCurrentMessengerScope } from './cache-scope';
import type { MentionPerson } from './mention-candidates';
import { cachedMessengerDirectory, fetchMessengerDirectory, refreshMessengerDirectory } from './messenger-directory';

export type PersonProfileRecord = {
	record: UserRecord;
	groups: OrgGroup[];
	userRecords: UserRecord[];
	representativeID?: string;
};

let loading: { key: string; generation: number; value: Promise<UsersResponse> } | null = null;
let remembered: UsersResponse | null = null;
const updateListeners = new Set<() => void>();

export function onPersonProfilesUpdated(listener: () => void): () => void {
	updateListeners.add(listener);
	return () => {
		updateListeners.delete(listener);
	};
}

function notifyPersonProfilesUpdated(): void {
	for (const listener of updateListeners) listener();
}

async function organizationDirectory(force = false): Promise<UsersResponse> {
	const scope = await messengerCacheScope();
	if (!force && loading?.key === scope.key && loading.generation === scope.generation) {
		return loading.value;
	}
	const lookup: { key: string; generation: number; value: Promise<UsersResponse> } = {
		...scope,
		value: Promise.resolve(undefined as unknown as UsersResponse)
	};
	lookup.value = supabaseOrganizationDirectory().then(async (directory) => {
		await requireCurrentMessengerScope(scope);
		if (loading === lookup) {
			remembered = directory;
			notifyPersonProfilesUpdated();
		}
		return directory;
	});
	loading = lookup;
	try {
		return await lookup.value;
	} catch (refusal) {
		if (loading === lookup) loading = null;
		throw refusal;
	}
}

onMessengerCacheReset(() => {
	loading = null;
	remembered = null;
});

function profileIn(directory: UsersResponse, memberID: string): PersonProfileRecord | undefined {
	const userRecords = directory.records ?? [];
	const record = userRecords.find((candidate) => candidate.memberID === memberID);
	if (!record) return undefined;
	return { record, groups: directory.availableGroups ?? [], userRecords, representativeID: directory.representativeID };
}

export function rememberedPersonProfile(person: MentionPerson): PersonProfileRecord | undefined {
	if (!isSupabaseConfigured() || !remembered) return undefined;
	const memberID = person.memberID || cachedMessengerDirectory()?.memberOfExternal.get(person.externalID);
	if (!memberID) return undefined;
	return profileIn(remembered, memberID);
}

export async function prefetchPersonProfiles(): Promise<void> {
	if (!isSupabaseConfigured()) return;
	await Promise.all([fetchMessengerDirectory(), organizationDirectory()]).catch((failure: unknown) => {
		console.warn('person profiles did not prefetch', failure);
	});
}

export async function refreshPersonProfiles(): Promise<void> {
	if (!isSupabaseConfigured()) return;
	invalidateCompanyDirectoryCache();
	await Promise.all([refreshMessengerDirectory(), organizationDirectory(true)]).catch((failure: unknown) => {
		console.warn('person profiles did not refresh', failure);
	});
}

export async function personProfileRecordOf(person: MentionPerson): Promise<PersonProfileRecord | undefined> {
	if (!isSupabaseConfigured()) return undefined;
	const memberID = person.memberID || (await fetchMessengerDirectory()).memberOfExternal.get(person.externalID);
	if (!memberID) return undefined;
	return profileIn(await organizationDirectory(), memberID);
}
