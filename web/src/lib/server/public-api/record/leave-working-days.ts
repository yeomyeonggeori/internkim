import { leaveWorkingDays, type LeaveWorkingDays } from '$lib/attendance/leave-working-days';
import { storedWorkPolicyRevisions } from '$lib/attendance/stored-work-policy';
import { defaultWorkPolicy, initialWorkPolicyEffectiveDate } from '$lib/attendance/work-policy-defaults';
import { companyCalendarHolidays, nationalCalendarHolidays } from '$lib/server/calendar/holidays';
import { nagerDateProvider } from '$lib/server/national-holidays';
import { shiftDay } from '$lib/time';
import { InputRefused } from '../refusal';
import type { RecordContext } from './company';
import { companyRowOf, holidaysHeld, workPolicyRows } from './company-tools';

const nationalHolidays = nagerDateProvider();

async function holidayDatesOf(context: RecordContext, firstDay: string, dayAfter: string): Promise<Set<string>> {
	const company = await companyRowOf(context);
	const national = await nationalCalendarHolidays(nationalHolidays, company.country, 'en', firstDay, dayAfter);
	const ofTheCompany = companyCalendarHolidays(holidaysHeld(company.rules), firstDay, dayAfter);
	return new Set([...national, ...ofTheCompany].map((holiday) => holiday.date));
}

export async function workingDaysOfLeave(
	context: RecordContext,
	firstDay: string,
	lastDay: string
): Promise<LeaveWorkingDays> {
	const [holidays, workPolicies] = await Promise.all([
		holidayDatesOf(context, firstDay, shiftDay(lastDay, 1)),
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
