import { shiftDay } from '$lib/time';
import {
	revisionForDate,
	workingDateForDate,
	type AttendanceWorkPolicyRevision
} from './work-calendar-derivation';

export type LeaveDayExcluded = {
	date: string;
	reason: 'holiday' | 'nonWorkingDay';
};

export type LeaveWorkingDays = {
	workingDates: string[];
	excludedDates: LeaveDayExcluded[];
};

export function leaveWorkingDays(
	firstDay: string,
	lastDay: string,
	revisions: AttendanceWorkPolicyRevision[],
	holidays: ReadonlySet<string>
): LeaveWorkingDays {
	const workingDates: string[] = [];
	const excludedDates: LeaveDayExcluded[] = [];
	for (let day = firstDay; day <= lastDay; day = shiftDay(day, 1)) {
		const isWorking = workingDateForDate(revisionForDate(revisions, day), day, holidays);
		if (isWorking) workingDates.push(day);
		else excludedDates.push({ date: day, reason: holidays.has(day) ? 'holiday' : 'nonWorkingDay' });
	}
	return { workingDates, excludedDates };
}
