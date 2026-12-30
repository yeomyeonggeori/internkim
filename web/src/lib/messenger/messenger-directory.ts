import { supabase } from '$lib/supabase';
import { personName } from '$lib/person-name';
import type { Locale } from '$lib/i18n/locale.svelte';
import type { MessengerPerson } from './messenger-api';
import { messengerCacheScope, onMessengerCacheReset, requireCurrentMessengerScope } from './cache-scope';

export type MessengerDirectory = {
	nameOfMember: Map<string, string>;
	nameOfExternal: Map<string, string>;
	memberOfExternal: Map<string, string>;
	externalsOfMember: Map<string, string[]>;
	memberOfEmail: Map<string, string>;
	pictureOfMember: Map<string, string>;
};

type ContactRow = { name: string; messenger: Record<string, string> | null };
type MemberRow = {
	id: string;
	name: string | null;
	email: string | null;
	profile_image: string | null;
	messenger: Record<string, string> | null;
};

let loading: { key: string; generation: number; value: Promise<MessengerDirectory> } | null = null;
let cached: MessengerDirectory | null = null;

export function cachedMessengerDirectory(): MessengerDirectory | undefined {
	return cached ?? undefined;
}

export async function fetchMessengerDirectory(): Promise<MessengerDirectory> {
	return loadMessengerDirectory(false);
}

export async function refreshMessengerDirectory(): Promise<MessengerDirectory> {
	return loadMessengerDirectory(true);
}

async function loadMessengerDirectory(force: boolean): Promise<MessengerDirectory> {
	const scope = await messengerCacheScope();
	if (!force && loading?.key === scope.key && loading.generation === scope.generation) {
		return loading.value;
	}
	const lookup: { key: string; generation: number; value: Promise<MessengerDirectory> } = {
		...scope,
		value: Promise.resolve(undefined as unknown as MessengerDirectory)
	};
	lookup.value = readMessengerDirectory().then(async (directory) => {
		await requireCurrentMessengerScope(scope);
		if (loading === lookup) cached = directory;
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

export function forgetMessengerDirectory(): void {
	loading = null;
	cached = null;
}

onMessengerCacheReset(forgetMessengerDirectory);

// A member's messenger account is part of who they are, and is kept on the
// member. contact is the company's address book for people who are not members
// of it, so a contact never names one.
async function readMessengerDirectory(): Promise<MessengerDirectory> {
	const client = supabase();

	const [members, people] = await Promise.all([
		client.from('member').select('id, name, email, profile_image, messenger').eq('is_in_the_record', true).returns<MemberRow[]>(),
		client.from('contact').select('name, messenger').returns<ContactRow[]>()
	]);
	if (members.error) throw new Error(members.error.message);
	if (people.error) throw new Error(people.error.message);

	const accounts = members.data.flatMap((member) =>
		Object.values(member.messenger ?? {})
			.filter(Boolean)
			.map((externalID) => [externalID, member.id] as const)
	);

	return {
		nameOfMember: new Map(members.data.map((member) => [member.id, displayNameOf(member)])),
		nameOfExternal: new Map(
			people.data.flatMap((person) =>
				Object.values(person.messenger ?? {})
					.filter(Boolean)
					.map((externalID) => [externalID, person.name] as const)
			)
		),
		memberOfExternal: new Map(accounts),
		externalsOfMember: externalsByMember(accounts),
		memberOfEmail: new Map(
			members.data.filter((member) => member.email).map((member) => [(member.email as string).toLowerCase(), member.id])
		),
		pictureOfMember: new Map(
			members.data.flatMap((member) => (member.profile_image ? [[member.id, member.profile_image] as const] : []))
		)
	};
}

// A member can hold an account on more than one messenger, and a conversation
// names them by whichever one it came from, so every account they hold is kept.
function externalsByMember(accounts: readonly (readonly [string, string])[]): Map<string, string[]> {
	const externals = new Map<string, string[]>();
	for (const [externalID, memberID] of accounts) {
		externals.set(memberID, [...(externals.get(memberID) ?? []), externalID]);
	}
	return externals;
}

export function externalIDsOfMember(directory: Pick<MessengerDirectory, 'externalsOfMember'>, memberID: string): string[] {
	return directory.externalsOfMember.get(memberID) ?? [];
}

// Every account a person holds, for a caller that would rather ask after all of
// them than decide which messenger the company is on. Nothing here knows that;
// the host does.
export function accountsHeldBy(
	person: { memberID?: string; email?: string },
	directory: Pick<MessengerDirectory, 'memberOfEmail' | 'externalsOfMember'>
): string[] {
	const memberID = person.memberID || directory.memberOfEmail.get((person.email ?? '').trim().toLowerCase());
	return memberID ? externalIDsOfMember(directory, memberID) : [];
}

export function externalIDFor(person: { memberID?: string; email?: string }, directory: MessengerDirectory): string {
	return accountsHeldBy(person, directory)[0] ?? '';
}

export function personKey(person: MessengerPerson): string {
	if (person.memberID) return `member:${person.memberID}`;
	return `external:${person.externalID ?? ''}`;
}

export function personOfKey(key: string): MessengerPerson {
	if (key.startsWith('member:')) return { memberID: key.slice('member:'.length) };
	if (key.startsWith('external:')) return { externalID: key.slice('external:'.length) };
	return {};
}

// A member's name is recorded given name first, so how it is written belongs to
// the language the reader picked; see personName. Everyone else in the address
// book keeps the name they arrived with — an entry there need not be a person's
// name at all, and rejoining "Intern Kim" or "Google Meet" as though it were
// one produces something nobody has ever been called.
export function personLabel(person: MessengerPerson, directory: MessengerDirectory, locale: Locale): string {
	const memberID = person.memberID ?? (person.externalID ? directory.memberOfExternal.get(person.externalID) : undefined);
	if (memberID) return personName(directory.nameOfMember.get(memberID) ?? '', locale);
	return directory.nameOfExternal.get(person.externalID ?? '') ?? '';
}

function displayNameOf(member: MemberRow): string {
	return member.name || (member.email ?? '').split('@')[0];
}

export async function haveIConnectedMyMessenger(): Promise<boolean> {
	const client = supabase();
	const { data } = await client.auth.getSession();
	const accountID = data.session?.user.id;
	if (!accountID) return false;
	const member = await client
		.from('member')
		.select('messenger')
		.eq('user_id', accountID)
		.maybeSingle<{ messenger: Record<string, string> | null }>();
	if (member.error || !member.data) return false;
	return Object.values(member.data.messenger ?? {}).some(Boolean);
}
