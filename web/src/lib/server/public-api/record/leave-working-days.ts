import { leaveWorkingDays, type LeaveWorkingDays } from '$lib/attendance/leave-working-days';
import { storedWorkPolicyRevisions } from '$lib/attendance/stored-work-policy';
import { defaultWorkPolicy, initialWorkPolicyEffectiveDate } from '$lib/attendance/work-policy-defaults';
import type { LeaveWorkingDaysGetInput, LeaveWorkingDaysGetResult } from '../catalog/leave-working-days';
import { InputRefused } from '../refusal';
import type { RecordContext } from './company';
import { companyRowOf, workPolicyRows } from './company-tools';
import { holidayDatesOf, periodBetween } from './days-off';

export async function leaveWorkingDaysGet(
	context: RecordContext,
	input: LeaveWorkingDaysGetInput
): Promise<LeaveWorkingDaysGetResult> {
	const { firstDay, lastDay } = periodBetween(input.from, input.to);
	const { workingDates, excludedDates } = await workingDaysOfLeave(context, firstDay, lastDay);
	return { days: workingDates.length, workingDates, excludedDates };
}

export async function workingDaysOfLeave(
	context: RecordContext,
	firstDay: string,
	lastDay: string
): Promise<LeaveWorkingDays> {
	const [holidays, workPolicies] = await Promise.all([
		companyRowOf(context).then((company) => holidayDatesOf(company, { firstDay, lastDay })),
		workPolicyRows(context)
	]);
	const stored = workPolicies[0]?.work_policy;
	const revisions =
		stored === null || stored === undefined
			? [{ ...defaultWorkPolicy(), effectiveDate: initialWorkPolicyEffectiveDate }]
			: storedWorkPolicyRevisions(stored, 'this company');
	return leaveWorkingDays(firstDay, lastDay, revisions, holidays);
}

export async function wholeDaysConsumed(
	context: RecordContext,
	firstDay: string,
	lastDay: string
): Promise<number> {
	const { workingDates } = await workingDaysOfLeave(context, firstDay, lastDay);
	if (workingDates.length === 0) {
		throw new InputRefused(
			`a leave from ${firstDay} to ${lastDay} covers no working day: each of its days is a day off or a holiday for this company`
		);
	}
	return workingDates.length;
}
