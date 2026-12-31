import { describe, expect, test } from 'bun:test';
import { leaveUsageIn, type CountedLeave } from '../../../../../src/lib/server/public-api/record/leave-usage';

const calendarYear = { month: 1, day: 1 };

function leaveOf(leave: Partial<CountedLeave>): CountedLeave {
	return { days: 1, status: 'approved', isDeducted: true, startDate: '2026-08-04', endDate: '2026-08-04', ...leave };
}

describe('the leave of a year', () => {
	test('is used once approved and reserved while it waits on a decision', () => {
		const usage = leaveUsageIn(
			[
				leaveOf({ days: 2, endDate: '2026-08-05' }),
				leaveOf({ days: 0.5, status: 'requested', startDate: '2026-09-01', endDate: '2026-09-01' })
			],
			2026,
			calendarYear,
			true
		);

		expect(usage).toEqual({ usedDays: 2, reservedDays: 0.5 });
	});

	test('is split where one leave crosses into the next year', () => {
		const crossing = leaveOf({ days: 4, startDate: '2026-12-30', endDate: '2027-01-02' });

		expect(leaveUsageIn([crossing], 2026, calendarYear, true).usedDays).toBe(2);
		expect(leaveUsageIn([crossing], 2027, calendarYear, true).usedDays).toBe(2);
	});

	test('opens on the day the company says it does', () => {
		const february = leaveOf({ startDate: '2026-02-10', endDate: '2026-02-10' });

		expect(leaveUsageIn([february], 2025, { month: 3, day: 1 }, true).usedDays).toBe(1);
		expect(leaveUsageIn([february], 2026, { month: 3, day: 1 }, true).usedDays).toBe(0);
	});

	test('leaves out what was rejected, what fell in another year, and what the entitlement does not pay for', () => {
		const usage = leaveUsageIn(
			[
				leaveOf({ status: 'rejected' }),
				leaveOf({ isDeducted: false }),
				leaveOf({ startDate: '2025-12-31', endDate: '2025-12-31' })
			],
			2026,
			calendarYear,
			true
		);

		expect(usage).toEqual({ usedDays: 0, reservedDays: 0 });
	});

	test('counts every kind when there is no entitlement to take it from', () => {
		const usage = leaveUsageIn(
			[leaveOf({ isDeducted: false }), leaveOf({ isDeducted: false, status: 'requested', days: 0.25 })],
			2026,
			calendarYear,
			false
		);

		expect(usage).toEqual({ usedDays: 1, reservedDays: 0.25 });
	});
});
