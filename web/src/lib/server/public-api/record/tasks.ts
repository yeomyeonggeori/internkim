import type { SupabaseClient } from '@supabase/supabase-js';
import { centralStatusFromWord, compatibilityOwnerOf } from '$lib/task/central-task';
import { titleNearness } from './hint-nearness';
import { HintRefused, normalized, resolveHint, titleReachOf, type HintMatcher, type HintSubject } from './hint-resolution';
import { peopleOfHints, personOfHint, type RecordPerson } from './people';
import type { CRMLinks } from './crm-tools';
import { Refusal, AccessRefused, TargetMissing, ServiceUnanswered, refusalOfPostgresError, type PostgresError } from '../refusal';

export type TaskRow = {
	id: string;
	parent_task_id: string | null;
	title: string;
	status: string;
	note: string | null;
	location: unknown;
	business: string | null;
	type: string | null;
	size: string | null;
	is_event: boolean;
	is_whole_day: boolean;
	is_open_to_company: boolean;
	notify_minutes_before: number | null;
	starts_at: string | null;
	ends_at: string | null;
	created_at: string;
	updated_at: string;
	organization_id: string | null;
	opportunity_id: string | null;
	contact_id: string | null;
	requester_id: string | null;
	task_participant: { member_id: string }[];
	task_deletable: boolean;
	task_updatable: boolean;
	task_last_day: string | null;
};

export const taskSelection =
	'id, parent_task_id, title, status, note, location, business, type, size, is_event, is_whole_day, is_open_to_company, notify_minutes_before, starts_at, ends_at, created_at, updated_at, organization_id, opportunity_id, contact_id, requester_id, task_participant (member_id), task_deletable, task_updatable, task_last_day';

export class WriteNotReadBack extends Refusal {
	readonly status = 502;
	readonly errorCode = 'record_write_not_read_back';
	readonly failureStage = 'result_verification';
	readonly retryable = true;
	readonly safeRetry = false;

	constructor(subject: string) {
		super(`the record saved this ${subject} and did not answer with it`);
	}
}

type FailedRead = { status: number; statusText: string; error: { message: string; code?: string } };

export class RecordReadFailed extends Refusal {
	readonly status = 503;
	readonly errorCode = 'record_read_failed';
	readonly failureStage = 'record_read';
	readonly retryable = true;
	readonly safeRetry = true;

	constructor(answer: FailedRead) {
		super(descriptionOfFailedRead(answer));
	}
}

function descriptionOfFailedRead({ status, statusText, error }: FailedRead): string {
	const code = error.code ? ` (${error.code})` : '';
	return `the record answered ${status} ${statusText}${code}: ${error.message || 'with no message'}`;
}

export function rowOfSavedID(rows: TaskRow[], savedID: string, subject: 'task' | 'event'): TaskRow {
	const saved = rows.find((row) => row.id === savedID);
	if (!saved) throw new WriteNotReadBack(subject);
	return saved;
}

function refusedWriteOf(error: PostgresError): Refusal {
	const refusal = refusalOfPostgresError(error);
	if (refusal instanceof AccessRefused) return new AccessRefused(error.message, 'task_write_forbidden');
	return refusal;
}

// PostgREST caps an unbounded select and says nothing about having done it, so
// a company past the cap would quietly lose tasks. Rows come a page at a time
// ordered by id, because ordering by anything that repeats drops rows at a page
// boundary; the answer is ordered by recency once every page is in.
const rowsPerPage = 500;

export type TaskReadScope = {
	linkedToOrganization?: boolean;
	organizationID?: string;
	opportunityID?: string;
	status?: string;
};

export const workColumn = 'is_work';

function kindColumn(areEvents: boolean): string {
	return areEvents ? 'is_event' : workColumn;
}

export async function tasksOfCompany(caller: SupabaseClient, areEvents: boolean, scope: TaskReadScope = {}): Promise<TaskRow[]> {
	const rows: TaskRow[] = [];
	for (let from = 0; ; from += rowsPerPage) {
		let query = caller
			.from('task')
			.select(taskSelection)
			.eq(kindColumn(areEvents), true);
		if (scope.linkedToOrganization && !scope.organizationID) query = query.not('organization_id', 'is', null);
		if (scope.organizationID) query = query.eq('organization_id', scope.organizationID);
		if (scope.opportunityID) query = query.eq('opportunity_id', scope.opportunityID);
		if (scope.status) query = query.eq('status', scope.status);
		const { data, error } = await query
			.order('id')
			.range(from, from + rowsPerPage - 1)
			.returns<TaskRow[]>();
		if (error) throw refusalOfPostgresError(error);
		const page = data ?? [];
		rows.push(...page);
		if (page.length < rowsPerPage) break;
	}
	return rows.sort((left, right) => right.updated_at.localeCompare(left.updated_at));
}

async function taskWithID(caller: SupabaseClient, taskID: string, areEvents: boolean): Promise<TaskRow | null> {
	const { data, error } = await caller.from('task').select(taskSelection)
		.eq('id', taskID).eq(kindColumn(areEvents), true).maybeSingle<TaskRow>();
	if (error) throw refusalOfPostgresError(error);
	return data;
}

export async function savedTaskByID(caller: SupabaseClient, taskID: string, areEvents: boolean): Promise<TaskRow> {
	const data = await taskWithID(caller, taskID, areEvents);
	return rowOfSavedID(data ? [data] : [], taskID, areEvents ? 'event' : 'task');
}

export async function recentTasksWithTitle(
	caller: SupabaseClient,
	title: string,
	now: Date,
	windowMilliseconds: number
): Promise<TaskRow[]> {
	const earliest = new Date(now.getTime() - windowMilliseconds).toISOString();
	const latest = new Date(now.getTime() + windowMilliseconds).toISOString();
	const { data, error } = await caller
		.from('task')
		.select(taskSelection)
		.eq(workColumn, true)
		.eq('title', title)
		.gte('created_at', earliest)
		.lte('created_at', latest)
		.order('updated_at', { ascending: false })
		.returns<TaskRow[]>();
	if (error) throw refusalOfPostgresError(error);
	return data ?? [];
}

const exactTaskUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function taskFromHint(
	caller: SupabaseClient,
	hint: string,
	areEvents: boolean,
	requesterID = ''
): Promise<TaskRow> {
	const identifier = hint.trim().toLowerCase();
	if (exactTaskUUID.test(identifier)) {
		const identified = await taskWithID(caller, identifier, areEvents);
		if (identified) return identified;
	}
	// A missing identifier can still be an exact title, including a UUID title.
	return taskOfHint(await tasksOfCompany(caller, areEvents), hint, areEvents ? 'event' : 'task', requesterID);
}

export async function tasksFromHints(
	caller: SupabaseClient,
	hints: string[],
	areEvents: boolean,
	requesterID = ''
): Promise<TaskRow[]> {
	if (hints.length === 0) return [];
	let loadedTasks: Promise<TaskRow[]> | null = null;
	const allTasks = () => (loadedTasks ??= tasksOfCompany(caller, areEvents));
	const subject = areEvents ? 'event' : 'task';
	return Promise.all(
		hints.map(async (hint) => {
			const identifier = hint.trim().toLowerCase();
			if (exactTaskUUID.test(identifier)) {
				const identified = await taskWithID(caller, identifier, areEvents);
				if (identified) return identified;
			}
			return taskOfHint(await allTasks(), hint, subject, requesterID);
		})
	);
}

const taskMatcher: HintMatcher<TaskRow> = {
	identifiersOf: (task) => [task.id],
	reachOf: titleReachOf((task) => task.title),
	nearnessTo: (task, hint) => titleNearness(normalized(hint), normalized(task.title))
};

export function taskOfHint(
	tasks: TaskRow[],
	hint: string,
	subject: HintSubject = 'task',
	requesterID = ''
): TaskRow {
	const resolution = resolveHint(hint, tasks, {
		...taskMatcher,
		...(requesterID ? { isPreferred: isOwnedBy(requesterID) } : {})
	});
	if (resolution.outcome === 'resolved') return resolution.match;
	throw new HintRefused(
		subject,
		hint.trim(),
		resolution.outcome,
		resolution.candidates.map((task) => ({ id: task.id, label: task.title }))
	);
}

function isOwnedBy(requesterID: string): (task: TaskRow) => boolean {
	return (task) =>
		compatibilityOwnerOf(task.task_participant.map(({ member_id }) => ({ id: member_id, name: '' }))).id ===
		requesterID;
}

// task_save writes every field it is given, so a patch that named only what
// changed would blank the rest. The row as it stands is the base; the input
// names the difference.
export function taskWriteArguments(
	row: TaskRow | null,
	written: {
		title?: string;
		status?: string;
		note?: string | null;
		business?: string | null;
		type?: string | null;
		size?: string | null;
		startsAt?: string | null;
		endsAt?: string | null;
		isEvent?: boolean;
		isWholeDay?: boolean;
		location?: { name: string } | null;
		notifyMinutesBefore?: number | null;
		participantIDs?: string[];
		parentTaskID?: string | null;
		links?: CRMLinks | null;
	}
): Record<string, unknown> {
	const held = (name: keyof TaskRow) => (row ? row[name] : null);
	const writesDates = written.startsAt !== undefined || written.endsAt !== undefined || !row;
	return {
		target_task_id: row?.id ?? null,
		target_title: written.title ?? row?.title ?? '',
		target_status: centralStatusFromWord(written.status ?? row?.status ?? 'planned'),
		target_note: written.note !== undefined ? written.note : (held('note') as string | null),
		target_business: written.business !== undefined ? written.business : (held('business') as string | null),
		target_type: written.type !== undefined ? written.type : (held('type') as string | null),
		target_size: written.size !== undefined ? written.size : (held('size') as string | null),
		target_starts_at: written.startsAt !== undefined ? written.startsAt : row?.starts_at ?? null,
		target_ends_at: written.endsAt !== undefined ? written.endsAt : row?.ends_at ?? null,
		target_write_dates: writesDates,
		target_is_event: written.isEvent ?? row?.is_event ?? false,
		target_location: written.location !== undefined ? written.location : row?.location ?? null,
		target_is_whole_day: written.isWholeDay ?? row?.is_whole_day ?? false,
		target_notify_minutes_before:
			written.notifyMinutesBefore !== undefined ? written.notifyMinutesBefore : row?.notify_minutes_before ?? null,
		target_participant_ids: written.participantIDs ?? row?.task_participant.map((one) => one.member_id) ?? [],
		...(row ? { target_expected_updated_at: row.updated_at } : newRowArguments(written))
	};
}

function newRowArguments(written: { parentTaskID?: string | null; links?: CRMLinks | null }): Record<string, unknown> {
	return {
		target_parent_task_id: written.parentTaskID ?? null,
		target_organization_id: written.links?.organization_id ?? null,
		target_opportunity_id: written.links?.opportunity_id ?? null,
		target_contact_id: written.links?.contact_id ?? null
	};
}

export async function saveTask(
	caller: SupabaseClient,
	argumentsOfSave: Record<string, unknown>
): Promise<string> {
	const { data, error } = await caller.rpc('task_save', argumentsOfSave);
	if (error) {
		throw refusedWriteOf(error);
	}
	if (typeof data !== 'string') throw new WriteNotReadBack('task');
	return data;
}

export async function saveTaskCompletingChildren(
	caller: SupabaseClient,
	argumentsOfSave: Record<string, unknown>
): Promise<string> {
	const { data, error } = await caller.rpc('task_save_completing_children', { save_arguments: argumentsOfSave });
	if (error) {
		throw refusedWriteOf(error);
	}
	if (typeof data !== 'string') throw new WriteNotReadBack('task');
	return data;
}

export async function saveTaskWithChildren(
	caller: SupabaseClient,
	argumentsOfSave: Record<string, unknown>,
	childTaskIDs: string[]
): Promise<string> {
	const { data, error } = await caller.rpc('task_save_with_children', {
		save_arguments: argumentsOfSave,
		child_ids: childTaskIDs
	});
	if (error) {
		throw refusedWriteOf(error);
	}
	if (typeof data !== 'string') throw new WriteNotReadBack('task');
	return data;
}

// PostgREST answers a delete row level security forbids with an empty list and
// no error, so the representation is the only proof anything went.
export async function deleteTask(caller: SupabaseClient, taskID: string): Promise<void> {
	const { data, error } = await caller.from('task').delete().eq('id', taskID).select('id').returns<{ id: string }[]>();
	if (error) throw refusalOfPostgresError(error);

	const deleted = data ?? [];
	if (deleted.length === 1 && deleted[0].id === taskID) return;
	if (deleted.length > 0) {
		throw new ServiceUnanswered('the record deleted something other than what was asked for');
	}
	throw await refusalForNothingDeleted(caller, taskID);
}

// PostgREST answers an empty list whether the row is gone or row level security
// refused it, so telling those apart takes a second read.
async function refusalForNothingDeleted(
	caller: SupabaseClient,
	taskID: string
): Promise<Refusal> {
	const { data } = await caller.from('task').select('id').eq('id', taskID).returns<{ id: string }[]>();
	if ((data ?? []).length > 0) {
		return new AccessRefused(
			'only an admin, the member who asked for it, or the people taking part in it can delete it',
			'task_write_forbidden'
		);
	}
	return new TargetMissing('this task is gone; it was deleted after the list that named it', 'task_not_found');
}

// A task nobody is named on has no owner, and the board reads the first
// participant as one. The requester standing alone is the sensible default.
export function participantsOfHints(
	people: RecordPerson[],
	hints: string[] | undefined,
	requesterID: string
): string[] | undefined {
	if (hints === undefined) return undefined;
	const named = peopleOfHints(people, hints, 'participant').map((person) => person.personID);
	return named.length > 0 ? named : [requesterID];
}
