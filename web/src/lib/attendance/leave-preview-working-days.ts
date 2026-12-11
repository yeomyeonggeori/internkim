import { shiftDay } from '$lib/time';
import { attendanceHolidayDates } from './attendance-holidays';
import { companyHolidayDatesBetween } from './company-holiday-dates';
import { leaveWorkingDays, type LeaveWorkingDays } from './leave-working-days';
import { supabaseCompanyHolidays } from './supabase-company-holidays';
import { answeredWorkPolicy } from './supabase-work-policy-settings';
import { defaultWorkPolicy, initialWorkPolicyEffectiveDate } from './work-policy-defaults';

export async function workingDaysOfLeaveAsked(firstDay: string, lastDay: string): Promise<LeaveWorkingDays> {
	const dayAfter = shiftDay(lastDay, 1);
	const [workPolicy, companyHolidays] = await Promise.all([answeredWorkPolicy(), supabaseCompanyHolidays()]);
	const holidays = await attendanceHolidayDates(
		{ from: firstDay, to: dayAfter },
		companyHolidayDatesBetween(companyHolidays, firstDay, dayAfter)
	);
	const revisions = workPolicy.policy?.revisions ?? [
		{ ...defaultWorkPolicy(), effectiveDate: initialWorkPolicyEffectiveDate }
	];
	return leaveWorkingDays(firstDay, lastDay, revisions, holidays);
}
