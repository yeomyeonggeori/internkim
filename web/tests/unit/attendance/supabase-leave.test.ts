import { afterAll, describe, expect, mock, test } from 'bun:test';

const publicAPICall = { ...(await import('../../../src/lib/public-api-call')) };
const nationalHoliday = '2026-08-04';

mock.module('../../../src/lib/public-api-call', () => ({
	...publicAPICall,
	invokeTool: async (name: string) => {
		if (name === 'leave_working_days_get') return {
			days: 1,
			workingDates: ['2026-08-03'],
			excludedDates: [{ date: nationalHoliday, reason: 'holiday' }]
		};
		throw new Error(`no answer for ${name}`);
	}
}));

const { supabaseLeavePreview } = await import('../../../src/lib/attendance/supabase-leave');

afterAll(() => {
	mock.module('../../../src/lib/public-api-call', () => publicAPICall);
});

describe('supabaseLeavePreview', () => {
	test('shows each working day the record counts and why it leaves out the rest', async () => {
		const preview = await supabaseLeavePreview({
			leaveTypeID: 'leave',
			unit: 'fullDay',
			startDate: '2026-08-03',
			endDate: '2026-08-04'
		});
		expect(preview.occurrences.map((occurrence) => occurrence.date)).toEqual(['2026-08-03']);
		expect(preview.excludedDates).toEqual([{ date: nationalHoliday, reason: 'holiday' }]);
		expect(preview.totalDeductionMilliDays).toBe(1000);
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
