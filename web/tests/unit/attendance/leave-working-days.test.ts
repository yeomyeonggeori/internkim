import { describe, expect, test } from 'bun:test';
import { leaveWorkingDays } from '../../../src/lib/attendance/leave-working-days';
import { defaultWorkPolicy, initialWorkPolicyEffectiveDate } from '../../../src/lib/attendance/work-policy-defaults';
import type { AttendanceWorkPolicyRevision } from '../../../src/lib/attendance/work-calendar-derivation';

function weekdaysFrom(effectiveDate: string, workingWeekdays: number[]): AttendanceWorkPolicyRevision {
	return { ...defaultWorkPolicy(), workingWeekdays, effectiveDate };
}

const weekdaysOnly = [weekdaysFrom(initialWorkPolicyEffectiveDate, [1, 2, 3, 4, 5])];
const noHolidays = new Set<string>();

describe('leaveWorkingDays', () => {
	test('counts a Friday-to-Monday leave as its two working days', () => {
		const counted = leaveWorkingDays('2026-11-13', '2026-11-16', weekdaysOnly, noHolidays);
		expect(counted.workingDates).toEqual(['2026-11-13', '2026-11-16']);
		expect(counted.excludedDates).toEqual([
			{ date: '2026-11-14', reason: 'nonWorkingDay' },
			{ date: '2026-11-15', reason: 'nonWorkingDay' }
		]);
	});

	test('leaves out a holiday that falls on a working day', () => {
		const counted = leaveWorkingDays('2026-11-16', '2026-11-18', weekdaysOnly, new Set(['2026-11-17']));
		expect(counted.workingDates).toEqual(['2026-11-16', '2026-11-18']);
		expect(counted.excludedDates).toEqual([{ date: '2026-11-17', reason: 'holiday' }]);
	});

	test('counts a Saturday for a company that works on Saturdays', () => {
		const sixDays = [weekdaysFrom(initialWorkPolicyEffectiveDate, [1, 2, 3, 4, 5, 6])];
		const counted = leaveWorkingDays('2026-11-13', '2026-11-16', sixDays, noHolidays);
		expect(counted.workingDates).toEqual(['2026-11-13', '2026-11-14', '2026-11-16']);
	});

	test('reads each day by the policy in force on it', () => {
		const changed = [
			weekdaysFrom(initialWorkPolicyEffectiveDate, [1, 2, 3, 4, 5]),
			weekdaysFrom('2026-11-21', [1, 2, 3, 4, 5, 6])
		];
		const counted = leaveWorkingDays('2026-11-14', '2026-11-21', changed, noHolidays);
		expect(counted.workingDates).toEqual(['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21']);
	});

	test('finds no working day in a weekend', () => {
		const counted = leaveWorkingDays('2026-11-14', '2026-11-15', weekdaysOnly, noHolidays);
		expect(counted.workingDates).toEqual([]);
	});
});
