import { expect, test } from 'bun:test';

import { dayTaskEventFromCalendarEvent, dayTaskEventFromCalendarHoliday } from '../../../src/routes/calendar/embed/calendar-event-mapping';
import { calendarGridEventsFromDayTaskEvents, calendarGridHolidayDateKeys } from '../../../src/routes/calendar/grid/calendar-grid-events';

const holiday = dayTaskEventFromCalendarHoliday({
	id: 'holiday-liberation-day',
	title: '대체공휴일',
	date: '2026-08-17',
	source: 'holiday_api',
	countryCode: 'KR',
	readOnly: true,
	color: '#dc2626'
});

const leave = dayTaskEventFromCalendarEvent({
	id: 'leave:leave-1',
	uid: 'leave:leave-1',
	title: '이샘플 · 휴가',
	description: '',
	location: '',
	startISO: '2026-08-18T15:00:00.000Z',
	endISO: '2026-08-20T15:00:00.000Z',
	timeZone: 'Asia/Seoul',
	isAllDay: true,
	color: '#dc2626',
	createdByEmail: '',
	createdByName: '',
	updatedAt: '2026-08-02T15:00:00.000Z',
	readOnly: true,
	source: 'leave'
});

test('counts a public holiday as a holiday date and a person on leave as an ordinary one', () => {
	const events = calendarGridEventsFromDayTaskEvents([holiday, leave]);

	expect(events.map((event) => event.readOnly)).toEqual([true, true]);
	expect([...calendarGridHolidayDateKeys(events)]).toEqual(['2026-08-17']);
});
