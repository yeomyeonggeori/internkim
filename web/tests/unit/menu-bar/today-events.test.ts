import { describe, expect, test } from 'bun:test';
import { eventDetailTextOf } from '../../../src/lib/menu-bar/menu-bar-format';
import { menuBarText } from '../../../src/lib/menu-bar/text';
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

	test('say how soon the next one starts, that it is on once started, and how long the others take', () => {
		const text = menuBarText.ko;
		const next = event('next', '2026-12-16T06:00:00.000Z', '2026-12-16T07:00:00.000Z', { location: '회의실 B' });
		const after = event('after', '2026-12-16T07:30:00.000Z', '2026-12-16T09:00:00.000Z');
		expect(eventDetailTextOf(next, true, now, text)).toBe('46분 뒤 · 회의실 B');
		expect(eventDetailTextOf(next, true, new Date('2026-12-16T06:01:00.000Z'), text)).toBe('지금 · 회의실 B');
		expect(eventDetailTextOf(after, false, now, text)).toBe('1시간 30분');
	});
});
