import type { SupabaseClient } from '@supabase/supabase-js';
import type { Environment } from '$lib/server/agent-request';
import type { CompanyToolCall } from '$lib/server/remove-the-reported-message';
import { localeOf, type Locale } from '$lib/i18n/locale';
import type { PublicAPIPermission } from '$lib/public-api-permission';
import { isValidTimeZone, timeZoneOfPerson } from '$lib/time';
import { labelsOfVocabulary, type CompanyLabels } from './labels';
import {
	leaveKindsOfPolicy,
	leaveTypeNamesOfPolicy,
	leaveYearStartOfPolicy,
	type LeaveYearStart,
	type LeaveKind
} from './leave';
import { peopleOfCompany, peopleOfCompanyByIDs, type RecordPerson } from './people';
import { teamsOfCompany, type RecordTeam } from './teams';
import type { TaskLabelDecider } from './task-labels';
import { refusalOfPostgresError } from '../refusal';

export type StoredWorkLocation = { name: string; color?: string };

export type RecordCompany = {
	id: string;
	name: string;
	country: string;
	locale: string | null;
	timezone: string | null;
	currency_code: string;
	work_locations: StoredWorkLocation[] | null;
	rules: Record<string, unknown> | null;
	profile: unknown;
	profile_image: string | null;
	task_vocabulary: unknown;
	crm_vocabulary: unknown;
};

export const recordCompanyColumns =
	'id, name, country, locale, timezone, currency_code, work_locations, rules, profile, profile_image, task_vocabulary, crm_vocabulary';

export type RecordContext = {
	caller: SupabaseClient;
	accountDirectory: SupabaseClient;
	requesterID: string;
	companyID: string;
	company?: RecordCompany;
	people: RecordPerson[];
	teams?: RecordTeam[];
	timeZone: string;
	labels: CompanyLabels;
	leaveKinds: LeaveKind[];
	leaveTypeNames: Map<string, string>;
	leaveYearStart: LeaveYearStart;
	locale: Locale;
	now: Date;
	decideTaskLabels: TaskLabelDecider;
};

export type ToolPlace = {
	environment: Environment;
	appAddress: string;
	backgroundWork?: (work: Promise<unknown>) => void;
	askTheCompany?: CompanyToolCall;
};

export type ToolBearer = {
	accessToken: string;
	permission: PublicAPIPermission;
	tokenName: string;
	isAgentSession: boolean;
};

export type PeopleRead = 'everyone' | 'requester' | 'nobody' | { personIDs: string[] };

function peopleOf(caller: SupabaseClient, peopleRead: PeopleRead, requesterID: string): Promise<RecordPerson[]> {
	if (peopleRead === 'nobody') return Promise.resolve([]);
	if (peopleRead === 'requester') return peopleOfCompanyByIDs(caller, [requesterID]);
	if (peopleRead === 'everyone') return peopleOfCompany(caller);
	return peopleOfCompanyByIDs(caller, peopleRead.personIDs);
}

export async function recordContextOf(
	caller: SupabaseClient,
	accountDirectory: SupabaseClient,
	requesterID: string,
	now: Date,
	decideTaskLabels: TaskLabelDecider,
	peopleRead: PeopleRead,
	includeTeams = false,
	resolvedCompany?: RecordCompany
): Promise<RecordContext> {
	const [company, people, teams] = await Promise.all([
		resolvedCompany
			? Promise.resolve({ data: resolvedCompany, error: null })
			: caller
					.from('company')
					.select(recordCompanyColumns)
					.limit(1)
					.single<RecordCompany>(),
		peopleOf(caller, peopleRead, requesterID),
		includeTeams ? teamsOfCompany(caller) : Promise.resolve(undefined)
	]);
	if (company.error) throw refusalOfPostgresError(company.error);

	return {
		caller,
		accountDirectory,
		requesterID,
		companyID: company.data.id,
		company: company.data,
		people,
		...(teams !== undefined ? { teams } : {}),
		timeZone: companyTimeZoneOf(company.data.timezone),
		labels: labelsOfVocabulary(company.data.task_vocabulary),
		leaveKinds: leaveKindsOfPolicy(company.data.rules),
		leaveTypeNames: leaveTypeNamesOfPolicy(company.data.rules),
		leaveYearStart: leaveYearStartOfPolicy(company.data.rules),
		locale: localeOf(company.data.locale),
		now,
		decideTaskLabels
	};
}

export function companyTimeZoneOf(timezone: string | null | undefined): string {
	const named = timezone?.trim() ?? '';
	if (named && isValidTimeZone(named)) return named;
	return 'Asia/Seoul';
}

export function personTimeZoneOf(context: RecordContext, personID: string): string {
	const person = context.people.find((candidate) => candidate.personID === personID);
	return timeZoneOfPerson(person, context.timeZone);
}

export function requesterTimeZoneOf(context: RecordContext): string {
	return personTimeZoneOf(context, context.requesterID);
}
