import { afterAll, describe, expect, mock, test } from 'bun:test';

const publicAPICall = { ...(await import('../../../src/lib/public-api-call')) };
const attendanceHolidays = { ...(await import('../../../src/lib/attendance/attendance-holidays')) };
const nationalHoliday = '2026-08-04';

mock.module('../../../src/lib/public-api-call', () => ({
	...publicAPICall,
	invokeTool: async (name: string) => {
		if (name === 'attendance_work_policy_get') return { timeZone: 'Asia/Seoul', workMode: 'flexible', policy: null, people: [] };
		if (name === 'company_holiday_list') return { count: 0, year: null, holidays: [] };
		throw new Error(`no answer for ${name}`);
	}
}));
mock.module('../../../src/lib/attendance/attendance-holidays', () => ({
	...attendanceHolidays,
	attendanceHolidayDates: async (range: { from: string; to: string }, companyHolidayDates: string[]) =>
		new Set([nationalHoliday, ...companyHolidayDates].filter((date) => date >= range.from && date < range.to))
}));

const { supabaseLeavePreview } = await import('../../../src/lib/attendance/supabase-leave');

afterAll(() => {
	mock.module('../../../src/lib/public-api-call', () => publicAPICall);
	mock.module('../../../src/lib/attendance/attendance-holidays', () => attendanceHolidays);
});

describe('supabaseLeavePreview', () => {
	test('counts the working days of a whole-day range and says why it leaves out the rest', async () => {
		const preview = await supabaseLeavePreview({
			leaveTypeID: 'leave',
			unit: 'fullDay',
			startDate: '2026-07-31',
			endDate: '2026-08-05'
		});
		expect(preview.occurrences.map((occurrence) => occurrence.date)).toEqual([
			'2026-07-31',
			'2026-08-03',
			'2026-08-05'
		]);
		expect(preview.excludedDates).toEqual([
			{ date: '2026-08-01', reason: 'nonWorkingDay' },
			{ date: '2026-08-02', reason: 'nonWorkingDay' },
			{ date: nationalHoliday, reason: 'holiday' }
		]);
		expect(preview.totalDeductionMilliDays).toBe(3000);
	});

	test('a single half day is half a day', async () => {
		const preview = await supabaseLeavePreview({
			leaveTypeID: 'leave',
			unit: 'halfDay',
			startDate: '2026-08-03'
		});
		expect(preview.occurrences).toHaveLength(1);
		expect(preview.totalDeductionMilliDays).toBe(500);
	});
});
