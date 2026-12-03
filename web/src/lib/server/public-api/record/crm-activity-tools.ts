import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import type { crmActivitySaveInputSchema } from '../catalog/crm';
import { activityDatesAnswered, activityDatesWritten } from './crm-activity-dates';
import { opportunityOfCRMHint, organizationOfCRMHint } from './crm-tools';
import { locationNameOf } from './event-tools';
import { taskAdd, taskUpdate } from './task-tools';
import { taskOfHint, taskSelection, tasksOfCompany, workColumn, WriteNotReadBack, type TaskReadScope, type TaskRow } from './tasks';
import { WorkspaceTaskSize, WorkspaceTaskStatus } from '../catalog/tools';
import type { RecordContext } from './company';
import type { CRMActivityListInput, CRMActivityListResult, CRMActivityResult, CRMActivitySaveResult } from '../catalog/crm';
import { InputRefused, refusalOfPostgresError } from '../refusal';

export type CRMActivitySaveInput = z.infer<typeof crmActivitySaveInputSchema>;

function participantHintsOf(input: CRMActivitySaveInput): string[] | undefined {
	if (input.participantPersonHints?.length) return input.participantPersonHints;
	if (input.ownerPersonHint) return [input.ownerPersonHint];
	return undefined;
}

function answeredActivity(context: RecordContext, row: TaskRow): CRMActivityResult {
	return {
		activityID: row.id,
		organizationID: row.organization_id ?? '',
		opportunityID: row.opportunity_id ?? '',
		contactID: row.contact_id ?? '',
		business: row.business ?? '',
		kind: row.type || 'task',
		title: row.title,
		occurredAt: row.starts_at ?? row.created_at,
		content: row.note ?? '',
		taskStatus: row.status,
		size: row.size ?? '',
		participantIDs: row.task_participant.map((participant) => participant.member_id),
		ownerPersonID: row.task_participant[0]?.member_id ?? '',
		requesterPersonID: row.requester_id ?? '',
		isEvent: row.is_event,
		isWholeDay: row.is_whole_day,
		...activityDatesAnswered(context, row),
		notifyMinutesBefore: row.notify_minutes_before,
		location: locationNameOf(row.location),
		createdAt: row.created_at,
		updatedAt: row.updated_at
	};
}

async function activitiesOfCompany(context: RecordContext, scope: TaskReadScope = {}): Promise<TaskRow[]> {
	const activities = await tasksOfCompany(context.caller, false, { ...scope, linkedToOrganization: true });
	return activities.sort((left, right) => right.created_at.localeCompare(left.created_at));
}

function searchableText(value: string): string {
	return value.trim().toLowerCase().split(/\s+/).join('');
}

export async function crmActivityList(
	context: RecordContext,
	input: CRMActivityListInput
): Promise<CRMActivityListResult> {
	const organizationID = input.organizationHint
		? (await organizationOfCRMHint(context, input.organizationHint)).id
		: '';
	const opportunityID = input.opportunityHint
		? (await opportunityOfCRMHint(context, input.opportunityHint)).id
		: '';
	const asked = searchableText(input.query ?? '');

	const rows = (await activitiesOfCompany(context, { organizationID, opportunityID })).filter((row) => {
		if (!asked) return true;
		return [row.title, row.note ?? ''].some((value) => searchableText(value).includes(asked));
	});

	return {
		count: rows.length,
		activities: rows.map((row) => answeredActivity(context, row)),
		registeredLabels: {
			businesses: context.labels.businesses,
			types: context.labels.types,
			sizes: Object.values(WorkspaceTaskSize),
			statuses: Object.values(WorkspaceTaskStatus)
		}
	};
}

const exactUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function activityWithID(caller: SupabaseClient, activityID: string): Promise<TaskRow | null> {
	const { data, error } = await caller
		.from('task')
		.select(taskSelection)
		.eq('id', activityID)
		.eq(workColumn, true)
		.not('organization_id', 'is', null)
		.maybeSingle<TaskRow>();
	if (error) throw refusalOfPostgresError(error);
	return data;
}

async function activityRowOfHint(context: RecordContext, hint: string): Promise<TaskRow> {
	const identifier = hint.trim().toLowerCase();
	if (exactUUID.test(identifier)) {
		const identified = await activityWithID(context.caller, identifier);
		if (identified) return identified;
	}
	return taskOfHint(await activitiesOfCompany(context), hint, 'task', context.requesterID);
}

async function activityByID(context: RecordContext, activityID: string): Promise<TaskRow> {
	const held = await activityWithID(context.caller, activityID);
	if (!held) throw new WriteNotReadBack('activity');
	return held;
}

const stageChangeKind = 'stage_change';

export async function crmActivitySave(
	context: RecordContext,
	input: CRMActivitySaveInput
): Promise<CRMActivitySaveResult> {
	const held = input.activityHint ? await activityRowOfHint(context, input.activityHint) : null;
	if (!held && !input.organizationHint?.trim()) {
		throw new InputRefused('an activity names the organization it is with');
	}
	if (!held && input.kind?.trim() === stageChangeKind) {
		throw new InputRefused('a stage change is recorded by moving the deal, not by writing an activity');
	}
	const links = {
		...(input.organizationHint !== undefined ? { organizationHint: input.organizationHint } : {}),
		...(input.opportunityHint !== undefined ? { opportunityHint: input.opportunityHint } : {}),
		...(input.contactHint !== undefined ? { contactHint: input.contactHint } : {})
	};
	const written = {
		...links,
		...(input.title !== undefined ? { title: input.title } : {}),
		...(input.business !== undefined ? { business: input.business } : {}),
		...(input.kind !== undefined && input.kind !== stageChangeKind ? { type: input.kind } : {}),
		...(input.note !== undefined ? { note: input.note } : {}),
		...(participantHintsOf(input) ? { participantPersonHints: participantHintsOf(input) } : {})
	};

	const asATask = {
		...written,
		...(input.status !== undefined ? { status: input.status } : {}),
		...activityDatesWritten(context, input, held),
		...(input.isEvent !== undefined ? { isEvent: input.isEvent } : {}),
		...(input.location !== undefined ? { location: input.location } : {}),
		...(input.notifyMinutesBefore !== undefined ? { notifyMinutesBefore: input.notifyMinutesBefore } : {})
	};
	const answered = held
		? await taskUpdate(context, { ...asATask, taskHint: held.id })
		: await taskAdd(context, asATask);
	return { ...answeredActivity(context, await activityByID(context, answered.taskID)), isNew: !held };
}
