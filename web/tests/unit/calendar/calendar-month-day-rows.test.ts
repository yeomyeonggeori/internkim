import { describe, expect, test } from 'bun:test';

import { calendarGridWeek } from '../../../src/routes/calendar/grid/calendar-grid-dates';
import { calendarGridWeekLayout, type CalendarGridEvent } from '../../../src/routes/calendar/grid/calendar-grid-layout';
import {
	calendarMonthDayRowCountForHeight,
	calendarMonthDayRows,
	calendarMonthVisibleSpans,
	calendarMonthVisibleWeekCountForHeight
} from '../../../src/routes/calendar/grid/calendar-month-day-rows';

function event(overrides: Partial<CalendarGridEvent> & Pick<CalendarGridEvent, 'id' | 'start' | 'end'>): CalendarGridEvent {
	return { title: overrides.id, isAllDay: false, color: '#000000', participants: [], ...overrides };
}

function allDay(id: string, startDay: number, endDay: number): CalendarGridEvent {
	return event({ id, start: new Date(2026, 9, startDay), end: new Date(2026, 9, endDay), isAllDay: true });
}

function meeting(id: string, day: number, hour: number): CalendarGridEvent {
	return event({ id, start: new Date(2026, 9, day, hour), end: new Date(2026, 9, day, hour + 1) });
}

const week = calendarGridWeek(new Date(2026, 9, 4));
const wednesdayIndex = 3;

describe('calendar month day rows', () => {
	test('steps visible week rows from 6 down to 4 as viewport height shrinks', () => {
		expect(calendarMonthVisibleWeekCountForHeight(0)).toBe(6);
		expect(calendarMonthVisibleWeekCountForHeight(900)).toBe(6);
		expect(calendarMonthVisibleWeekCountForHeight(672)).toBe(6);
		expect(calendarMonthVisibleWeekCountForHeight(671)).toBe(5);
		expect(calendarMonthVisibleWeekCountForHeight(560)).toBe(5);
		expect(calendarMonthVisibleWeekCountForHeight(559)).toBe(4);
		expect(calendarMonthVisibleWeekCountForHeight(360)).toBe(4);
	});

	test('steps available event rows from 6 down to 1 as week height shrinks', () => {
		expect(calendarMonthDayRowCountForHeight(0)).toBe(3);
		expect(calendarMonthDayRowCountForHeight(220)).toBe(6);
		expect(calendarMonthDayRowCountForHeight(150)).toBe(6);
		expect(calendarMonthDayRowCountForHeight(149)).toBe(5);
		expect(calendarMonthDayRowCountForHeight(131)).toBe(5);
		expect(calendarMonthDayRowCountForHeight(130)).toBe(4);
		expect(calendarMonthDayRowCountForHeight(112)).toBe(4);
		expect(calendarMonthDayRowCountForHeight(111)).toBe(3);
		expect(calendarMonthDayRowCountForHeight(93)).toBe(3);
		expect(calendarMonthDayRowCountForHeight(92)).toBe(2);
		expect(calendarMonthDayRowCountForHeight(74)).toBe(2);
		expect(calendarMonthDayRowCountForHeight(73)).toBe(1);
		expect(calendarMonthDayRowCountForHeight(40)).toBe(1);
	});

	test('shows every event when they fit in the available rows', () => {
		const layout = calendarGridWeekLayout(week, [allDay('holiday', 7, 8), meeting('standup', 7, 9), meeting('review', 7, 14)]);

		const rows = calendarMonthDayRows(layout, wednesdayIndex, 3);

		expect(rows.spanLaneCount).toBe(1);
		expect(rows.visibleTimedEntries.map((entry) => entry.event.id)).toEqual(['standup', 'review']);
		expect(rows.hiddenCount).toBe(0);
	});

	test('shows a multi-day span in the last row when no covered day overflows', () => {
		const layout = calendarGridWeekLayout(week, [allDay('first', 7, 8), allDay('second', 5, 9), allDay('third', 6, 10)]);

		const rows = calendarMonthDayRows(layout, wednesdayIndex, 3);

		expect(calendarMonthVisibleSpans(layout, 3).map((span) => span.event.id)).toEqual(['second', 'third', 'first']);
		expect(rows.spanLaneCount).toBe(3);
		expect(rows.visibleTimedEntries).toEqual([]);
		expect(rows.hiddenCount).toBe(0);
	});

	test('moves the last multi-day lane into the more count when a covered day also has timed events', () => {
		const layout = calendarGridWeekLayout(week, [
			allDay('holiday', 7, 8),
			allDay('trip', 5, 9),
			allDay('booth', 6, 10),
			meeting('standup', 7, 9)
		]);

		const rows = calendarMonthDayRows(layout, wednesdayIndex, 3);

		expect(calendarMonthVisibleSpans(layout, 3).map((span) => span.event.id)).toEqual(['trip', 'booth']);
		expect(rows.spanLaneCount).toBe(2);
		expect(rows.visibleTimedEntries).toEqual([]);
		expect(rows.hiddenCount).toBe(2);
	});

	test('shows up to 6 events when tall enough and steps down cleanly to 1 row', () => {
		const sixEvents = [
			allDay('leave', 7, 10),
			meeting('m1', 7, 9),
			meeting('m2', 7, 10),
			meeting('m3', 7, 11),
			meeting('m4', 7, 13),
			meeting('m5', 7, 14)
		];
		const sixLayout = calendarGridWeekLayout(week, sixEvents);
		const atSix = calendarMonthDayRows(sixLayout, wednesdayIndex, 6);
		expect(atSix.spanLaneCount).toBe(1);
		expect(atSix.visibleTimedEntries.map((entry) => entry.event.id)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
		expect(atSix.hiddenCount).toBe(0);

		const sevenLayout = calendarGridWeekLayout(week, [...sixEvents, meeting('m6', 7, 15)]);
		expect(calendarMonthDayRows(sevenLayout, wednesdayIndex, 6)).toMatchObject({
			spanLaneCount: 1,
			hiddenCount: 2
		});
		expect(calendarMonthDayRows(sevenLayout, wednesdayIndex, 6).visibleTimedEntries).toHaveLength(4);
		expect(calendarMonthDayRows(sevenLayout, wednesdayIndex, 5).visibleTimedEntries).toHaveLength(3);
		expect(calendarMonthDayRows(sevenLayout, wednesdayIndex, 5).hiddenCount).toBe(3);
		expect(calendarMonthDayRows(sevenLayout, wednesdayIndex, 4).visibleTimedEntries).toHaveLength(2);
		expect(calendarMonthDayRows(sevenLayout, wednesdayIndex, 4).hiddenCount).toBe(4);
		expect(calendarMonthDayRows(sevenLayout, wednesdayIndex, 3).visibleTimedEntries).toHaveLength(1);
		expect(calendarMonthDayRows(sevenLayout, wednesdayIndex, 3).hiddenCount).toBe(5);
		expect(calendarMonthDayRows(sevenLayout, wednesdayIndex, 2).visibleTimedEntries).toHaveLength(0);
		expect(calendarMonthDayRows(sevenLayout, wednesdayIndex, 2).hiddenCount).toBe(6);
		expect(calendarMonthDayRows(sevenLayout, wednesdayIndex, 1)).toEqual({
			spanLaneCount: 0,
			visibleTimedEntries: [],
			hiddenCount: 7
		});
	});

	test('shows a single event cleanly when only one row fits', () => {
		const singleSpanLayout = calendarGridWeekLayout(week, [allDay('leave', 7, 9)]);
		expect(calendarMonthVisibleSpans(singleSpanLayout, 1).map((span) => span.event.id)).toEqual(['leave']);
		expect(calendarMonthDayRows(singleSpanLayout, wednesdayIndex, 1)).toEqual({
			spanLaneCount: 1,
			visibleTimedEntries: [],
			hiddenCount: 0
		});

		const singleTimedLayout = calendarGridWeekLayout(week, [meeting('standup', 7, 9)]);
		expect(calendarMonthDayRows(singleTimedLayout, wednesdayIndex, 1).visibleTimedEntries.map((entry) => entry.event.id)).toEqual(['standup']);
		expect(calendarMonthDayRows(singleTimedLayout, wednesdayIndex, 1).hiddenCount).toBe(0);
	});
});
