import { describe, expect, test } from 'bun:test';
import { eventDetailTextOf } from '../../../src/lib/menu-bar/menu-bar-format';
import { remainingEventsOf, type UpcomingEvent } from '../../../src/lib/menu-bar/upcoming-events';

const now = new Date('2026-12-16T05:14:00.000Z');

function event(eventID: string, startsAt: string, endsAt: string, overrides: Partial<UpcomingEvent> = {}): UpcomingEvent {
	return { eventID, title: eventID, location: '', startsAt, endsAt, isWholeDay: false, ...overrides };
}

describe('the events still to come', () => {
	test('drop the ended ones and keep the ongoing, by start with whole-day ones last', () => {
		const events = [
			event('later', '2026-12-16T07:30:00.000Z', '2026-12-16T08:00:00.000Z'),
			event('ended', '2026-12-16T04:00:00.000Z', '2026-12-16T05:00:00.000Z'),
			event('ongoing', '2026-12-16T05:00:00.000Z', '2026-12-16T06:00:00.000Z'),
			event('day off', '2026-12-15T15:00:00.000Z', '2026-12-16T15:00:00.000Z', { isWholeDay: true })
		];
		expect(remainingEventsOf(events, now, 'Asia/Seoul').map((found) => found.eventID)).toEqual(['ongoing', 'later', 'day off']);
	});

	test('order the days first, each with its whole-day events last', () => {
		const events = [
			event('tomorrow', '2026-12-17T01:00:00.000Z', '2026-12-17T02:00:00.000Z'),
			event('tomorrow off', '2026-12-16T15:00:00.000Z', '2026-12-17T15:00:00.000Z', { isWholeDay: true }),
			event('today', '2026-12-16T08:00:00.000Z', '2026-12-16T09:00:00.000Z'),
			event('started yesterday', '2026-12-15T01:00:00.000Z', '2026-12-16T10:00:00.000Z')
		];
		expect(remainingEventsOf(events, now, 'Asia/Seoul').map((found) => found.eventID)).toEqual(['started yesterday', 'today', 'tomorrow', 'tomorrow off']);
	});

	test('describe an event by its place alone', () => {
		expect(eventDetailTextOf(event('next', '2026-12-16T06:00:00.000Z', '2026-12-16T07:00:00.000Z', { location: ' 회의실 B ' }))).toBe('회의실 B');
		expect(eventDetailTextOf(event('after', '2026-12-16T07:30:00.000Z', '2026-12-16T09:00:00.000Z'))).toBe('');
	});
});
