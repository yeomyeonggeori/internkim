import { describe, expect, test } from 'bun:test';
import { addCalendarGridDays, calendarGridDateKey } from '../../../src/routes/calendar/grid/calendar-grid-dates';
import { dominantVisibleMonth, type WeekRowBox } from '../../../src/routes/calendar/grid/calendar-month-visible-weeks';

describe('dominantVisibleMonth', () => {
	function buildWeeks(startDate: Date, count: number, rowHeight = 120) {
		const rows: WeekRowBox[] = [];
		const weekDays = new Map<string, Date[]>();
		for (let index = 0; index < count; index += 1) {
			const weekStart = addCalendarGridDays(startDate, index * 7);
			const key = calendarGridDateKey(weekStart);
			rows.push({ weekStartKey: key, offsetTop: index * rowHeight, offsetHeight: rowHeight });
			weekDays.set(
				key,
				Array.from({ length: 7 }, (_, dayOffset) => addCalendarGridDays(weekStart, dayOffset))
			);
		}
		return { rows, weekDays };
	}

	test('keeps the current active month when two months are tied within hysteresis', () => {
		const { rows, weekDays } = buildWeeks(new Date(2026, 11, 6), 8, 120);
		// 2026-12-06..2026-12-26 (21 days Dec) + 2026-12-27..2027-01-16 (5 days Dec, 16 days Jan) -> Dec leads,
		// shift down so Dec and Jan tie exactly (21 days each in 6 visible weeks).
		const exactHalfOverlaps = [
			{ weekStartKey: '2026-12-13', visiblePixels: 120 },
			{ weekStartKey: '2026-12-20', visiblePixels: 120 },
			{ weekStartKey: '2026-12-27', visiblePixels: 120 },
			{ weekStartKey: '2027-01-03', visiblePixels: 120 },
			{ weekStartKey: '2027-01-10', visiblePixels: 120 },
			{ weekStartKey: '2027-01-17', visiblePixels: 60 }
		];
		// Dec: 7+7+5 = 19*120 = 2280; Jan: 2*120 + 7*120 + 7*120 + 7*60 = 2340 (within 2.6%, so test exact tie)
		const tiedOverlaps = [
			{ weekStartKey: '2026-12-13', visiblePixels: 120 },
			{ weekStartKey: '2026-12-20', visiblePixels: 120 },
			{ weekStartKey: '2026-12-27', visiblePixels: 120 },
			{ weekStartKey: '2027-01-03', visiblePixels: 120 },
			{ weekStartKey: '2027-01-10', visiblePixels: 120 },
			{ weekStartKey: '2027-01-17', visiblePixels: 34 }
		];
		// Dec = 19 * 120 = 2280, Jan = 16 * 120 + 7 * 34 = 2158 -> Dec; now make Jan = 2300 (within 2% of 2280)
		const nearTieOverlaps = [
			{ weekStartKey: '2026-12-13', visiblePixels: 120 },
			{ weekStartKey: '2026-12-20', visiblePixels: 120 },
			{ weekStartKey: '2026-12-27', visiblePixels: 120 },
			{ weekStartKey: '2027-01-03', visiblePixels: 120 },
			{ weekStartKey: '2027-01-10', visiblePixels: 120 },
			{ weekStartKey: '2027-01-17', visiblePixels: 54 }
		];
		// Dec = 2280, Jan = 1920 + 378 = 2298 (2280 / 2298 = 0.992 >= 0.98 -> keeps Dec)
		expect(dominantVisibleMonth(nearTieOverlaps, weekDays, new Date(2026, 11, 1))).toEqual(new Date(2026, 11, 1));
		expect(dominantVisibleMonth(exactHalfOverlaps, weekDays, new Date(2026, 11, 1))).toEqual(new Date(2027, 0, 1));
		expect(dominantVisibleMonth(tiedOverlaps, weekDays, new Date(2027, 0, 1))).toEqual(new Date(2026, 11, 1));
	});
});
