import type { SupabaseClient } from '@supabase/supabase-js';
import { personName } from '$lib/person-name';
import { mondayOf } from '$lib/time';
import { taskReportOf, taskReportSpan, type CompletedTask, type ReportedPerson } from '$lib/task/task-report';
import type { TaskReportPerson } from '$lib/task/task-report-contract';
import { taskSizes } from '$lib/task/task-sizes';
import type { TaskReportGetInput, TaskReportGetResult } from '../catalog/task-report';
import { InputRefused } from '../refusal';
import type { RecordContext } from './company';
import { dayIn, isADay } from './days';
import { registeredLabelsOf } from './labels';
import { peopleOfHints } from './people';
import { lastDayBetween, taskChildProgressForBoard } from './task-board';
import { RecordReadFailed, workColumn } from './tasks';

type CompletedTaskRow = {
	id: string;
	business: string | null;
	type: string | null;
	size: string | null;
	task_last_day: string;
	task_participant: { member_id: string }[];
};

const completedColumns = 'id, business, type, size, task_last_day, task_participant (member_id)';
const rowsPerPage = 500;

export async function taskReportGet(context: RecordContext, input: TaskReportGetInput): Promise<TaskReportGetResult> {
	const weekStart = mondayOf(dayReported(context, input.date));
	const rows = await tasksCompletedIn(context, weekStart);
	const report = taskReportOf(await tasksCountedOnce(context.caller, rows), peopleStillHere(context), weekStart);
	return {
		...report,
		people: peopleAsked(context, report.people, input.personHints),
		sizes: taskSizes(context.locale).map(({ label: _label, ...size }) => size),
		registeredLabels: registeredLabelsOf(context.labels)
	};
}

function dayReported(context: RecordContext, asked: string | undefined): string {
	if (asked === undefined) return dayIn(context.timeZone, context.now);
	if (!isADay(asked)) throw new InputRefused(`date ${asked} is not a calendar date (YYYY-MM-DD)`);
	return asked;
}

function peopleStillHere(context: RecordContext): ReportedPerson[] {
	return context.people
		.filter((person) => person.employmentStatus !== 'departed')
		.map((person) => ({ personID: person.personID, name: personName(person.name, context.locale) }));
}

function peopleAsked(context: RecordContext, scored: TaskReportPerson[], personHints: string[] | undefined): TaskReportPerson[] {
	const named = (personHints ?? []).filter((hint) => hint.trim() !== '');
	if (named.length === 0) return scored;
	const askedIDs = new Set(peopleOfHints(context.people, named).map((person) => person.personID));
	return scored.filter((person) => askedIDs.has(person.personID));
}

async function tasksCompletedIn(context: RecordContext, weekStart: string): Promise<CompletedTaskRow[]> {
	const { firstDay, lastDay } = taskReportSpan(weekStart);
	const endsInTheSpan = `and(${lastDayBetween(context.timeZone, firstDay, lastDay)})`;
	const rows: CompletedTaskRow[] = [];
	for (let from = 0; ; from += rowsPerPage) {
		const answer = await context.caller
			.from('task')
			.select(completedColumns)
			.eq(workColumn, true)
			.eq('status', 'completed')
			.or(endsInTheSpan)
			.order('id')
			.range(from, from + rowsPerPage - 1)
			.returns<CompletedTaskRow[]>();
		if (answer.error) throw new RecordReadFailed(answer);
		rows.push(...(answer.data ?? []));
		if ((answer.data ?? []).length < rowsPerPage) return rows;
	}
}

async function tasksCountedOnce(caller: SupabaseClient, rows: CompletedTaskRow[]): Promise<CompletedTask[]> {
	const countedByChildren = await taskChildProgressForBoard(caller, rows.map((row) => row.id));
	return rows.filter((row) => !(row.id in countedByChildren)).map(completedTaskOf);
}

function completedTaskOf(row: CompletedTaskRow): CompletedTask {
	return {
		participantIDs: row.task_participant.map(({ member_id }) => member_id),
		business: row.business ?? '',
		type: row.type ?? '',
		size: row.size ?? '',
		completedOn: row.task_last_day
	};
}
