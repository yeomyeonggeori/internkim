import { describe, expect, test } from 'bun:test';
import { addCalendarGridDays, calendarGridDateKey } from '../../../src/routes/calendar/grid/calendar-grid-dates';
import {
	dominantVisibleMonth,
	measureVisibleWeekElements,
	measureVisibleWeekOverlaps,
	measureVisibleWeekRows,
	type WeekRowBox
} from '../../../src/routes/calendar/grid/calendar-month-visible-weeks';

function makeRows(count: number, rowHeight = 120, baseTop = 32): WeekRowBox[] {
	return Array.from({ length: count }, (_, index) => ({
		weekStartKey: `2026-W${String(index + 1).padStart(2, '0')}`,
		offsetTop: baseTop + index * rowHeight,
		offsetHeight: rowHeight
	}));
}

function makeContainer(rows: WeekRowBox[], scrollTop: number, clientHeight: number): HTMLElement {
	return {
		scrollTop,
		clientHeight,
		children: rows.map((row) => ({
			offsetTop: row.offsetTop,
			offsetHeight: row.offsetHeight,
			dataset: { weekStart: row.weekStartKey }
		}))
	} as unknown as HTMLElement;
}

describe('measureVisibleWeekRows', () => {
	test('finds first visible, last visible, and top anchor week in one pass', () => {
		const rows = makeRows(21, 120, 32);
		// scrollTop = 600 (exactly at row 5), viewport height = 600 (5 rows: rows 5..9)
		expect(measureVisibleWeekRows(rows, 600, 600)).toEqual({
			firstVisibleKey: '2026-W06',
			lastVisibleKey: '2026-W10',
			topWeekStartKey: '2026-W06'
		});
	});

	test('skips a barely visible sliver at the top for topWeekStartKey while keeping it in visible range', () => {
		const rows = makeRows(21, 120, 32);
		// Row 5 spans [600, 720]; scrollTop = 715 leaves only 5px (<= 8px threshold) of row 5 visible
		expect(measureVisibleWeekRows(rows, 715, 600)).toEqual({
			firstVisibleKey: '2026-W06',
			lastVisibleKey: '2026-W11',
			topWeekStartKey: '2026-W07'
		});
	});

	test('returns empty strings for empty rows or zero viewport height', () => {
		expect(measureVisibleWeekRows([], 0, 600)).toEqual({
			firstVisibleKey: '',
			lastVisibleKey: '',
			topWeekStartKey: ''
		});
		expect(measureVisibleWeekRows(makeRows(5), 0, 0)).toEqual({
			firstVisibleKey: '',
			lastVisibleKey: '',
			topWeekStartKey: ''
		});
	});

	test('measureVisibleWeekElements shares the exact same binary-search behavior as measureVisibleWeekRows', () => {
		const rows = makeRows(21, 120, 0);
		expect(measureVisibleWeekElements(makeContainer(rows, 600, 600))).toEqual(
			measureVisibleWeekRows(rows, 600, 600)
		);
		expect(measureVisibleWeekElements(makeContainer(rows, 715, 600))).toEqual(
			measureVisibleWeekRows(rows, 715, 600)
		);
		expect(measureVisibleWeekElements(makeContainer([], 0, 600))).toEqual({
			firstVisibleKey: '',
			lastVisibleKey: '',
			topWeekStartKey: ''
		});
	});
});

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

	test('picks the month occupying the majority of visible viewport area rather than only the top row', () => {
		const { rows, weekDays } = buildWeeks(new Date(2026, 10, 15), 12, 120);
		// Row 2 is 2026-11-29 (Dec 2026 start week). Scrolling to row 1 (2026-11-22) still shows 5 weeks of Dec.
		const overlaps = measureVisibleWeekOverlaps(rows, 120, 720);
		expect(dominantVisibleMonth(overlaps, weekDays)).toEqual(new Date(2026, 11, 1));

		// Scrolling to row 4 (2026-12-13) shows 2.5 weeks of Dec and 3.5 weeks of Jan -> Jan wins.
		const janOverlaps = measureVisibleWeekOverlaps(rows, 480, 720);
		expect(dominantVisibleMonth(janOverlaps, weekDays)).toEqual(new Date(2027, 0, 1));
	});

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
