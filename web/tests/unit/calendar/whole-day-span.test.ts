import { describe, expect, test } from 'bun:test';
import { isLocalWholeDaySpan, normalizedEventSpan } from '../../../src/lib/calendar/whole-day-span';
import { dayTaskEventFromCalendarEvent } from '../../../src/routes/calendar/embed/calendar-event-mapping';
import { createCalendarModelEvent } from '../../../src/routes/calendar/embed/calendar-event-model';
import { calendarGridEventFromDayTaskEvent } from '../../../src/routes/calendar/grid/calendar-grid-events';

describe('normalizedEventSpan', () => {
	test('treats a midnight-to-next-midnight event (00:00-24:00) as all-day', () => {
		const span = normalizedEventSpan(
			'2026-09-02T00:00:00+09:00',
			'2026-09-03T00:00:00+09:00',
			'Asia/Seoul',
			false
		);

		expect(span).toEqual({
			isAllDay: true,
			endISO: '2026-09-03T00:00:00+09:00'
		});
	});

	test('treats a multi-day midnight-to-midnight event as all-day', () => {
		const span = normalizedEventSpan(
			'2026-09-01T15:00:00.000Z',
			'2026-09-04T15:00:00.000Z',
			'Asia/Seoul',
			false
		);

		expect(span).toEqual({
			isAllDay: true,
			endISO: '2026-09-04T15:00:00.000Z'
		});
	});

	test('treats a 00:00 to 23:59:59.999 or 23:59:00 event as all-day with exclusive next-day midnight', () => {
		expect(
			normalizedEventSpan(
				'2026-09-02T00:00:00+09:00',
				'2026-09-02T23:59:59.999+09:00',
				'Asia/Seoul',
				false
			)
		).toEqual({
			isAllDay: true,
			endISO: '2026-09-02T15:00:00.000Z'
		});

		expect(
			normalizedEventSpan(
				'2026-09-02T00:00:00+09:00',
				'2026-09-02T23:59:00+09:00',
				'Asia/Seoul',
				false
			)
		).toEqual({
			isAllDay: true,
			endISO: '2026-09-02T15:00:00.000Z'
		});
	});

	test('keeps timed events starting or ending at midnight as timed', () => {
		expect(
			normalizedEventSpan(
				'2026-09-02T00:00:00+09:00',
				'2026-09-02T01:00:00+09:00',
				'Asia/Seoul',
				false
			)
		).toEqual({
			isAllDay: false,
			endISO: '2026-09-02T01:00:00+09:00'
		});

		expect(
			normalizedEventSpan(
				'2026-09-02T22:00:00+09:00',
				'2026-09-03T00:00:00+09:00',
				'Asia/Seoul',
				false
			)
		).toEqual({
			isAllDay: false,
			endISO: '2026-09-03T00:00:00+09:00'
		});
	});
});

describe('00:00-24:00 mapping into calendar model and grid', () => {
	test('maps a 00:00-24:00 calendar event as an all-day model event on that day', () => {
		const mapped = dayTaskEventFromCalendarEvent({
			id: 'full-day-timed',
			uid: 'full-day-timed',
			title: '워크숍',
			description: '',
			location: '',
			startISO: '2026-09-02T00:00:00+09:00',
			endISO: '2026-09-03T00:00:00+09:00',
			timeZone: 'Asia/Seoul',
			isAllDay: false,
			color: '',
			createdByEmail: '',
			createdByName: '',
			updatedAt: '2026-09-01T00:00:00Z'
		});

		expect(mapped.allDay).toBe(true);
		expect(mapped.start).toEqual(new Date(2026, 8, 2));
		expect(mapped.end).toEqual(new Date(2026, 8, 2));
	});

	test('maps a local 00:00 to next-day 00:00 model event into a single-day all-day grid event', () => {
		const model = createCalendarModelEvent({
			id: 'local-full-day',
			title: '전사 행사',
			start: new Date(2026, 8, 2, 0, 0, 0),
			end: new Date(2026, 8, 3, 0, 0, 0),
			allDay: false
		});

		const gridEvent = calendarGridEventFromDayTaskEvent(model);

		expect(gridEvent.isAllDay).toBe(true);
		expect(gridEvent.start).toEqual(new Date(2026, 8, 2, 0, 0, 0));
		expect(gridEvent.end).toEqual(new Date(2026, 8, 3, 0, 0, 0));
	});

	test('detects local 00:00 to 23:59 span as all-day', () => {
		const result = isLocalWholeDaySpan(new Date(2026, 8, 2, 0, 0, 0), new Date(2026, 8, 2, 23, 59, 0));

		expect(result).toEqual({
			isAllDay: true,
			exclusiveEnd: new Date(2026, 8, 3, 0, 0, 0)
		});
	});
});
