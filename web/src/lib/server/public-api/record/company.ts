import type { SupabaseClient } from '@supabase/supabase-js';
import type { Environment } from '$lib/server/agent-request';
import { localeOf, type Locale } from '$lib/i18n/locale';
import { labelsOfVocabulary, type CompanyLabels } from './labels';
import {
	leaveKindsOfPolicy,
	leaveTypeNamesOfPolicy,
	leaveYearStartOfPolicy,
	type LeaveYearStart,
	type LeaveKind
} from './leave';
import { peopleOfCompany, peopleOfCompanyByIDs, type RecordPerson } from './people';
import type { TaskLabelDecider } from './task-labels';
import { refusalOfPostgresError } from '../refusal';

export type RecordContext = {
	caller: SupabaseClient;
	accountDirectory: SupabaseClient;
	requesterID: string;
	companyID: string;
	people: RecordPerson[];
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
};

export type PeopleRead = 'everyone' | 'nobody' | { personIDs: string[] };

function peopleOf(caller: SupabaseClient, peopleRead: PeopleRead): Promise<RecordPerson[]> {
	if (peopleRead === 'nobody') return Promise.resolve([]);
	if (peopleRead === 'everyone') return peopleOfCompany(caller);
	return peopleOfCompanyByIDs(caller, peopleRead.personIDs);
}

type CompanyRow = {
	id: string;
	task_vocabulary: unknown;
	timezone: string | null;
	locale: string | null;
	rules: unknown;
};

export async function recordContextOf(
	caller: SupabaseClient,
	accountDirectory: SupabaseClient,
	requesterID: string,
	now: Date,
	decideTaskLabels: TaskLabelDecider,
	peopleRead: PeopleRead
): Promise<RecordContext> {
	const [company, people] = await Promise.all([
		caller
			.from('company')
			.select('id, task_vocabulary, timezone, locale, rules')
			.limit(1)
			.single<CompanyRow>(),
		peopleOf(caller, peopleRead)
	]);
	if (company.error) throw refusalOfPostgresError(company.error);

	return {
		caller,
		accountDirectory,
		requesterID,
		companyID: company.data.id,
		people,
		labels: labelsOfVocabulary(company.data.task_vocabulary, company.data.timezone),
		leaveKinds: leaveKindsOfPolicy(company.data.rules),
		leaveTypeNames: leaveTypeNamesOfPolicy(company.data.rules),
		leaveYearStart: leaveYearStartOfPolicy(company.data.rules),
		locale: localeOf(company.data.locale),
		now,
		decideTaskLabels
	};
}
