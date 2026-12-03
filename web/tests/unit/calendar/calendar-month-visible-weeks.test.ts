import { describe, expect, test } from 'bun:test';
import {
	measureVisibleWeekElements,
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
