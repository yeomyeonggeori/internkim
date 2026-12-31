import { attendanceHolidayDates } from './attendance-holidays';
import { leaveWorkingDays, type LeaveWorkingDays } from './leave-working-days';
import { answeredWorkPolicy } from './supabase-work-policy-settings';
import { defaultWorkPolicy, initialWorkPolicyEffectiveDate } from './work-policy-defaults';

export async function workingDaysOfLeaveAsked(firstDay: string, lastDay: string): Promise<LeaveWorkingDays> {
	const [workPolicy, holidays] = await Promise.all([answeredWorkPolicy(), attendanceHolidayDates(firstDay, lastDay)]);
	const revisions = workPolicy.policy?.revisions ?? [
		{ ...defaultWorkPolicy(), effectiveDate: initialWorkPolicyEffectiveDate }
	];
	return leaveWorkingDays(firstDay, lastDay, revisions, holidays);
}
