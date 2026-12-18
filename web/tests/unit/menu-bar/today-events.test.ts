import { describe, expect, test } from 'bun:test';
import { eventDetailTextOf } from '../../../src/lib/menu-bar/menu-bar-format';
import { remainingEventsOf, type TodayEvent } from '../../../src/lib/menu-bar/today-events';

const now = new Date('2026-12-16T05:14:00.000Z');

function event(eventID: string, startsAt: string, endsAt: string, overrides: Partial<TodayEvent> = {}): TodayEvent {
	return { eventID, title: eventID, location: '', startsAt, endsAt, isWholeDay: false, ...overrides };
}

describe('the events left today', () => {
	test('drop the ended ones and keep the ongoing, by start with whole-day ones last', () => {
		const events = [
			event('later', '2026-12-16T07:30:00.000Z', '2026-12-16T08:00:00.000Z'),
			event('ended', '2026-12-16T04:00:00.000Z', '2026-12-16T05:00:00.000Z'),
			event('ongoing', '2026-12-16T05:00:00.000Z', '2026-12-16T06:00:00.000Z'),
			event('day off', '2026-12-15T15:00:00.000Z', '2026-12-16T15:00:00.000Z', { isWholeDay: true })
		];
		expect(remainingEventsOf(events, now).map((found) => found.eventID)).toEqual(['ongoing', 'later', 'day off']);
	});

	test('describe an event by its place alone', () => {
		expect(eventDetailTextOf(event('next', '2026-12-16T06:00:00.000Z', '2026-12-16T07:00:00.000Z', { location: ' 회의실 B ' }))).toBe('회의실 B');
		expect(eventDetailTextOf(event('after', '2026-12-16T07:30:00.000Z', '2026-12-16T09:00:00.000Z'))).toBe('');
	});
});
