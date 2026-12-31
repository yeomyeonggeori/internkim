import type { SupabaseClient } from '@supabase/supabase-js';
import type { MemberKind } from '$lib/server/public-api/catalog/people';
import { handleFromEmail } from '$lib/server/member-directory';
import { personReachOf, personReferenceNearness } from '$lib/person-name';
import { emailNearness, typoNearness } from './hint-nearness';
import {
	HintRefused,
	normalized,
	resolveHint,
	type HintCandidate,
	type HintMatcher,
	type HintSubject
} from './hint-resolution';
import { refusalOfPostgresError } from '../refusal';

export type RecordPerson = {
	personID: string;
	name: string;
	email: string;
	isAdmin: boolean;
	kind: MemberKind;
	employmentStatus: string;
	jobTitle: string;
	teamID: string;
	supervisorID: string;
	phoneNumber: string;
	hireDate: string;
	departureDate: string;
	timeZone: string;
	hasMessengerAccount?: boolean;
};

type MemberRow = {
	id: string;
	name: string | null;
	email: string | null;
	is_admin: boolean;
	kind: MemberKind;
	status: string;
	job_title: string | null;
	team_id: string | null;
	supervisor_id: string | null;
	phone_number: string | null;
	joined_at: string | null;
	departed_on: string | null;
	timezone: string | null;
	messenger: Record<string, string> | null;
};

const directoryColumns =
	'id, name, email, is_admin, kind, status, job_title, team_id, supervisor_id, phone_number, joined_at, departed_on, timezone, messenger';

export function displayNameOf(member: { name: string | null; email: string | null }): string {
	return member.name?.trim() || (member.email ?? '').split('@')[0];
}

export function requesterIsAdmin(people: RecordPerson[], requesterID: string): boolean {
	return people.some((person) => person.personID === requesterID && person.isAdmin);
}

export function mentionOf(displayName: string): string {
	const named = displayName.trim();
	return named ? `@${named}` : '';
}

export function handleOf(email: string): string {
	const handle = handleFromEmail(email);
	return handle ? `@${handle}` : '';
}

export async function peopleOfCompany(caller: SupabaseClient): Promise<RecordPerson[]> {
	return membersOfCompany(caller, { isInTheRecord: true });
}

export async function peopleWhoLeft(caller: SupabaseClient): Promise<RecordPerson[]> {
	return membersOfCompany(caller, { isInTheRecord: false });
}

async function membersOfCompany(caller: SupabaseClient, filter: { isInTheRecord: boolean }): Promise<RecordPerson[]> {
	const { data, error } = await caller
		.from('member')
		.select(directoryColumns)
		.eq('is_in_the_record', filter.isInTheRecord)
		.order('name')
		.returns<MemberRow[]>();
	if (error) throw refusalOfPostgresError(error);
	return (data ?? []).map(recordPersonOf);
}

export async function peopleOfCompanyByIDs(caller: SupabaseClient, personIDs: string[]): Promise<RecordPerson[]> {
	const { data, error } = await caller
		.from('member')
		.select(directoryColumns)
		.in('id', personIDs)
		.eq('is_in_the_record', true)
		.returns<MemberRow[]>();
	if (error) throw refusalOfPostgresError(error);
	return (data ?? []).map(recordPersonOf);
}

function recordPersonOf(member: MemberRow): RecordPerson {
	return {
		personID: member.id,
		name: displayNameOf(member),
		email: member.email ?? '',
		isAdmin: member.is_admin,
		kind: member.kind,
		employmentStatus: member.status,
		jobTitle: member.job_title ?? '',
		teamID: member.team_id ?? '',
		supervisorID: member.supervisor_id ?? '',
		phoneNumber: member.phone_number ?? '',
		hireDate: member.joined_at ? String(member.joined_at).slice(0, 10) : '',
		departureDate: member.departed_on ?? '',
		timeZone: member.timezone ?? '',
		hasMessengerAccount: Object.values(member.messenger ?? {}).some(Boolean)
	};
}

export async function personOfCompanyByID(
	caller: SupabaseClient,
	personID: string
): Promise<RecordPerson | null> {
	const { data, error } = await caller
		.from('member')
		.select(directoryColumns)
		.eq('id', personID)
		.maybeSingle<MemberRow>();
	if (error) throw refusalOfPostgresError(error);
	return data ? recordPersonOf(data) : null;
}

export async function representativeOfCompany(
	caller: SupabaseClient,
	companyID: string
): Promise<RecordPerson | undefined> {
	const { data, error } = await caller
		.from('member')
		.select(directoryColumns)
		.eq('company_id', companyID)
		.eq('is_representative', true)
		.eq('is_in_the_record', true)
		.maybeSingle<MemberRow>();
	if (error) throw refusalOfPostgresError(error);
	return data ? recordPersonOf(data) : undefined;
}

const personMatcher: HintMatcher<RecordPerson> = {
	identifiersOf: (person) => [person.personID, person.email, handleOf(person.email)],
	reachOf: (person, asked) => personReachOf(asked, person),
	nearnessTo: (person, hint) =>
		Math.max(
			typoNearness(normalized(hint), normalized(person.name)),
			emailNearness(normalized(hint), normalized(person.email)),
			typoNearness(withoutAtSign(normalized(hint)), handleFromEmail(person.email)),
			personReferenceNearness(hint, person)
		)
};

function withoutAtSign(value: string): string {
	return value.startsWith('@') ? value.slice(1) : value;
}

export function personOfHint(
	people: RecordPerson[],
	hint: string,
	subject: HintSubject = 'person'
): RecordPerson {
	const resolution = resolveHint(hint, people, personMatcher);
	if (resolution.outcome === 'resolved') return resolution.match;
	throw new HintRefused(subject, hint.trim(), resolution.outcome, resolution.candidates.map(candidateOf));
}

export function candidateOf(person: RecordPerson): HintCandidate {
	const handle = handleOf(person.email);
	return {
		id: person.personID,
		label: person.name,
		...(person.email ? { email: person.email } : {}),
		...(handle ? { handle } : {})
	};
}

export function peopleOfHints(
	people: RecordPerson[],
	hints: string[],
	subject: HintSubject = 'person'
): RecordPerson[] {
	const resolved: RecordPerson[] = [];
	for (const hint of hints) {
		const person = personOfHint(people, hint, subject);
		if (!resolved.some((held) => held.personID === person.personID)) resolved.push(person);
	}
	return resolved;
}
