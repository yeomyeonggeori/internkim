import { leaveDaysInYear } from '$lib/attendance/leave-year-share';
import type { LeaveYearStart } from './leave';

export type CountedLeave = {
	days: number;
	status: string;
	isDeducted: boolean;
	startDate: string;
	endDate: string;
};

export type LeaveUsage = { usedDays: number; reservedDays: number };

export function leaveUsageIn(
	leave: CountedLeave[],
	year: number,
	yearStart: LeaveYearStart,
	hasEntitlement: boolean
): LeaveUsage {
	const counted = leave.filter((one) => !hasEntitlement || one.isDeducted);
	const daysOf = (status: string) =>
		thousandths(
			counted
				.filter((one) => one.status === status)
				.map((one) => leaveDaysInYear(one.days, one.startDate, one.endDate, year, yearStart.month, yearStart.day))
				.reduce((total, days) => total + days, 0)
		);
	return { usedDays: daysOf('approved'), reservedDays: daysOf('requested') };
}

function thousandths(days: number): number {
	return Math.round(days * 1000) / 1000;
}
