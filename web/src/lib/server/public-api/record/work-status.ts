import type { SupabaseClient } from '@supabase/supabase-js';
import {
	calculateSupabaseEmployeeWorkStatus,
	periodDaysOf,
	type SupabaseWorkStatusAttendance,
	type SupabaseWorkStatusLeave
} from '$lib/attendance/employee-work-status';
import { parseSupabaseWorkPolicies } from '$lib/attendance/supabase-work-policy';
import { personName } from '$lib/person-name';
import { isPlainDay, shiftDay } from '$lib/time';
import type { AttendanceEmployeeWorkStatus, AttendanceWorkDayStatus } from '../../../../routes/attendance/attendance-api';
import type { AttendanceWorkStatusGetInput, AttendanceWorkStatusGetResult, WorkedDay, WorkedPerson } from '../catalog/work-status';
import { AccessRefused, InputRefused, refusalOfPostgresError } from '../refusal';
import { personTimeZoneOf, requesterTimeZoneOf, type RecordContext } from './company';
import { companyRowOf, teamViewVisibleTo, workPolicyRows } from './company-tools';
import { holidayDatesOf } from './days-off';
import { ascendingPositions, pageOf } from './list-page';
import { requesterIsAdmin, type RecordPerson } from './people';
import { whoseRecords, whoseRecordsHolds } from './whose';

const rowsPerPage = 1000;
const byName = {
	positionOf: (person: RecordPerson) => [person.name, person.personID],
	compare: ascendingPositions
};

export async function attendanceWorkStatusGet(
	context: RecordContext,
	input: AttendanceWorkStatusGetInput
): Promise<AttendanceWorkStatusGetResult> {
	const company = await companyRowOf(context);
	const asked = peopleAsked(context, input);
	if (!mayReadHoursOf(context, asked, teamViewVisibleTo(company.rules))) {
		throw new AccessRefused("a colleague's hours are kept to administrators in this company");
	}
	const { items: people, totalCount, nextCursor } = pageOf('attendance_work_status_get', asked, byName, input);
	const days = periodDaysOf({ period: input.period, anchor: dayAsked(input.date) }, requesterTimeZoneOf(context), context.now);
	const periodStart = days[0];
	const periodEnd = days[days.length - 1];
	const personIDs = people.map((person) => person.personID);
	const [attendance, leave, policyRows, holidays] = await Promise.all([
		attendanceAround(context.caller, personIDs, periodStart, periodEnd),
		approvedLeaveAround(context.caller, personIDs, periodStart, periodEnd),
		workPolicyRows(context),
		holidayDatesOf(company, { firstDay: periodStart, lastDay: periodEnd })
	]);
	const policies = parseSupabaseWorkPolicies(policyRows);
	const hoursOf = (person: RecordPerson): WorkedPerson => {
		const policy = policies.get(person.personID);
		if (!policy) throw new Error(`the record answered no work policy for member ${person.personID}`);
		const status = calculateSupabaseEmployeeWorkStatus({
			member: { id: person.personID, name: person.name, email: person.email, is_admin: person.isAdmin, joined_at: null },
			days,
			timeZone: personTimeZoneOf(context, person.personID),
			attendance,
			leave,
			policy,
			holidays,
			now: context.now
		});
		return workedPersonOf(person.personID, personName(person.name, context.locale), status, input.includeDays === true);
	};
	return {
		period: input.period,
		periodStart,
		periodEnd,
		people: people.map(hoursOf),
		count: people.length,
		totalCount,
		...(nextCursor ? { nextCursor } : {})
	};
}

function peopleAsked(context: RecordContext, input: AttendanceWorkStatusGetInput): RecordPerson[] {
	const whose = whoseRecords(context.people, input.personHints, input.scope, context.requesterID);
	return context.people.filter((person) =>
		whose.everyone ? person.employmentStatus !== 'departed' : whoseRecordsHolds(whose, person.personID)
	);
}

function mayReadHoursOf(context: RecordContext, asked: RecordPerson[], isTeamViewVisibleToAll: boolean): boolean {
	if (isTeamViewVisibleToAll || requesterIsAdmin(context.people, context.requesterID)) return true;
	return asked.every((person) => person.personID === context.requesterID);
}

function dayAsked(date: string | undefined): string {
	if (date === undefined) return '';
	if (!isPlainDay(date)) throw new InputRefused(`date ${date} is not a calendar date (YYYY-MM-DD)`);
	return date;
}

function workedPersonOf(
	personID: string,
	person: string,
	status: AttendanceEmployeeWorkStatus,
	includesDays: boolean
): WorkedPerson {
	const daysWhere = (holds: (day: AttendanceWorkDayStatus) => boolean) => status.days.filter(holds).length;
	return {
		personID,
		person,
		workMode: status.workMode,
		...minutesOf(status),
		isWorking: status.isWorking,
		lateDayCount: daysWhere((day) => day.late),
		leftEarlyDayCount: daysWhere((day) => day.earlyLeave),
		missedCoreTimeDayCount: daysWhere((day) => day.coreTimeMissed),
		needsReviewDayCount: daysWhere((day) => day.needsReview),
		...(includesDays ? { days: status.days.map(workedDayOf) } : {})
	};
}

function workedDayOf(day: AttendanceWorkDayStatus): WorkedDay {
	return {
		date: day.date,
		isWorkingDay: day.workingDate,
		isOnLeave: day.status === 'leave',
		...minutesOf(day),
		isLate: day.late,
		leftEarly: day.earlyLeave,
		missedCoreTime: day.coreTimeMissed,
		needsReview: day.needsReview
	};
}

function minutesOf(status: AttendanceEmployeeWorkStatus | AttendanceWorkDayStatus) {
	return {
		targetMinutes: status.targetMinutes,
		workedMinutes: status.actualMinutes,
		openShiftMinutes: status.provisionalMinutes,
		leaveMinutes: status.leaveMinutes,
		remainingMinutes: status.remainingMinutes,
		overtimeMinutes: status.overtimeMinutes,
		nightMinutes: status.nightMinutes
	};
}

function instantsAround(firstDay: string, lastDay: string): { from: string; until: string } {
	return { from: `${shiftDay(firstDay, -2)}T00:00:00Z`, until: `${shiftDay(lastDay, 3)}T00:00:00Z` };
}

async function attendanceAround(
	caller: SupabaseClient,
	personIDs: string[],
	firstDay: string,
	lastDay: string
): Promise<SupabaseWorkStatusAttendance[]> {
	const { from, until } = instantsAround(firstDay, lastDay);
	const rows: SupabaseWorkStatusAttendance[] = [];
	for (let offset = 0; ; offset += rowsPerPage) {
		const { data, error } = await caller
			.from('attendance')
			.select('member_id, kind, occurred_at, location')
			.in('member_id', personIDs)
			.gte('occurred_at', from)
			.lt('occurred_at', until)
			.order('occurred_at')
			.order('id')
			.range(offset, offset + rowsPerPage - 1)
			.returns<SupabaseWorkStatusAttendance[]>();
		if (error) throw refusalOfPostgresError(error);
		rows.push(...data);
		if (data.length < rowsPerPage) return rows;
	}
}

async function approvedLeaveAround(
	caller: SupabaseClient,
	personIDs: string[],
	firstDay: string,
	lastDay: string
): Promise<SupabaseWorkStatusLeave[]> {
	const { from, until } = instantsAround(firstDay, lastDay);
	const { data, error } = await caller
		.from('leave')
		.select('member_id, days, starts_at, ends_at, status')
		.in('member_id', personIDs)
		.eq('status', 'approved')
		.lt('starts_at', until)
		.gt('ends_at', from)
		.returns<SupabaseWorkStatusLeave[]>();
	if (error) throw refusalOfPostgresError(error);
	return data.map((row) => ({ ...row, days: -Number(row.days) }));
}
