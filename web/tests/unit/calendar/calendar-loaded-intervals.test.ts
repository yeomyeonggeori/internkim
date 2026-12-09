import { describe, expect, test } from 'bun:test';
import { createCalendarEventLoader } from '../../../src/routes/calendar/embed/calendar-event-loader';
import {
	expandedCalendarPrefetchInterval,
	hasCalendarTimeIntervalOverlap,
	isCalendarTimeIntervalCovered,
	mergeCalendarTimeIntervals,
	uncoveredCalendarTimeIntervals
} from '../../../src/routes/calendar/embed/calendar-loaded-intervals';
import type { CalendarModelEvent } from '../../../src/routes/calendar/embed/calendar-event-model';
import type { CalendarEvent } from '../../../src/routes/calendar/embed/calendar-event-persistence';

function sampleEvent(id: string, startISO: string, endISO: string): CalendarEvent {
	return {
		id,
		uid: id,
		title: id,
		description: '',
		location: '',
		startISO,
		endISO,
		timeZone: 'Asia/Seoul',
		isAllDay: false,
		color: '#2563eb',
		participants: [],
		createdByEmail: 'admin@example.com',
		createdByName: 'admin',
		updatedAt: startISO
	};
}

describe('calendar loaded intervals', () => {
	test('merges overlapping and adjacent intervals in ascending order', () => {
		expect(
			mergeCalendarTimeIntervals([
				{ start: 20, end: 30 },
				{ start: 0, end: 10 },
				{ start: 10, end: 25 },
				{ start: 40, end: 50 },
				{ start: 5, end: 5 }
			])
		).toEqual([
			{ start: 0, end: 30 },
			{ start: 40, end: 50 }
		]);
	});

	test('returns only uncovered gaps inside a requested range', () => {
		const covered = [
			{ start: 10, end: 20 },
			{ start: 30, end: 40 }
		];
		expect(uncoveredCalendarTimeIntervals(covered, 0, 50)).toEqual([
			{ start: 0, end: 10 },
			{ start: 20, end: 30 },
			{ start: 40, end: 50 }
		]);
		expect(isCalendarTimeIntervalCovered(covered, 10, 20)).toBe(true);
		expect(isCalendarTimeIntervalCovered(covered, 15, 25)).toBe(false);
		expect(hasCalendarTimeIntervalOverlap(covered, 19, 25)).toBe(true);
		expect(hasCalendarTimeIntervalOverlap(covered, 20, 30)).toBe(false);
	});

	test('expands leading and trailing edge gaps for smoother prefetching', () => {
		const oct = new Date(2026, 9, 1).getTime();
		const apr = new Date(2027, 3, 1).getTime();
		const may = new Date(2027, 4, 1).getTime();
		const aug = new Date(2027, 7, 1).getTime();
		expect(expandedCalendarPrefetchInterval({ start: apr, end: may }, oct, may, 3)).toEqual({
			start: apr,
			end: aug
		});

		const may2026 = new Date(2026, 4, 1).getTime();
		const aug2026 = new Date(2026, 7, 1).getTime();
		const sep2026 = new Date(2026, 8, 1).getTime();
		const mar2027 = new Date(2027, 2, 1).getTime();
		expect(expandedCalendarPrefetchInterval({ start: aug2026, end: sep2026 }, aug2026, mar2027, 3)).toEqual({
			start: may2026,
			end: sep2026
		});
	});
});

describe('calendar event loader ensureRangeLoaded', () => {
	test('prefetches only the uncovered edge without hiding existing events or flashing initial loading', async () => {
		const requestedRanges: Array<{ start: Date; end: Date }> = [];
		let visibleEvents: CalendarModelEvent[] = [];
		let calendarEvents: CalendarModelEvent[] = [];
		const initialLoadingTransitions: boolean[] = [];

		const catalog = [
			sampleEvent('nov-event', '2026-11-15T01:00:00+09:00', '2026-11-15T02:00:00+09:00'),
			sampleEvent('dec-event', '2026-12-10T01:00:00+09:00', '2026-12-10T02:00:00+09:00'),
			sampleEvent('jan-event', '2027-01-12T01:00:00+09:00', '2027-01-12T02:00:00+09:00'),
			sampleEvent('apr-event', '2027-04-08T01:00:00+09:00', '2027-04-08T02:00:00+09:00')
		];

		const loader = createCalendarEventLoader(
			{
				isBrowser: () => true,
				getLocale: () => 'ko',
				errorFallback: () => 'error',
				holidayErrorFallback: () => 'holiday error',
				getCalendarEvents: () => calendarEvents,
				getVisibleEvents: () => visibleEvents,
				applyCalendarEventsChanges: (changes) => {
					calendarEvents = [
						...calendarEvents.filter((event) => !changes.delete.includes(event.id)),
						...changes.add
					];
				},
				triggerCalendarRender: () => {},
				setVisibleEvents: (events) => {
					visibleEvents = events;
				},
				setEventCount: () => {},
				setIsLoading: () => {},
				setIsInitialLoading: (value) => {
					initialLoadingTransitions.push(value);
				},
				setErrorMessage: () => {},
				refreshSelectedMonthDateCell: () => {}
			},
			{
				fetchEvents: async (startDate, endDate) => {
					requestedRanges.push({ start: startDate, end: endDate });
					return catalog.filter(
						(event) =>
							new Date(event.endISO).getTime() > startDate.getTime() &&
							new Date(event.startISO).getTime() < endDate.getTime()
					);
				},
				fetchHolidays: async () => ({ holidays: [], degraded: false })
			}
		);

		// Initial load for Dec 2026 window: Sep 2026 .. Apr 2027
		await loader.ensureRangeLoaded(
			new Date(2026, 8, 1),
			new Date(2027, 3, 1),
			new Date(2026, 11, 1),
			new Date(2027, 0, 1)
		);
		expect(visibleEvents.map((event) => event.id)).toEqual(['nov-event', 'dec-event', 'jan-event']);
		expect(requestedRanges).toHaveLength(1);
		expect(initialLoadingTransitions.filter(Boolean)).toHaveLength(1);
		const initialLoadingCallCount = initialLoadingTransitions.length;

		// Scrolling to Jan 2027 (window Oct 2026 .. May 2027):
		// Active month Jan 2027 is already covered, so only the trailing gap (Apr..Aug 2027) prefetches silently.
		await loader.ensureRangeLoaded(
			new Date(2026, 9, 1),
			new Date(2027, 4, 1),
			new Date(2027, 0, 1),
			new Date(2027, 1, 1)
		);
		expect(requestedRanges).toHaveLength(2);
		expect(requestedRanges[1]).toEqual({ start: new Date(2027, 3, 1), end: new Date(2027, 7, 1) });
		expect(visibleEvents.map((event) => event.id)).toEqual(['nov-event', 'dec-event', 'jan-event', 'apr-event']);
		expect(initialLoadingTransitions).toHaveLength(initialLoadingCallCount);

		// Scrolling to Feb 2027 (window Nov 2026 .. Jun 2027): already covered -> zero extra fetches.
		await loader.ensureRangeLoaded(
			new Date(2026, 10, 1),
			new Date(2027, 5, 1),
			new Date(2027, 1, 1),
			new Date(2027, 2, 1)
		);
		expect(requestedRanges).toHaveLength(2);
		expect(visibleEvents.map((event) => event.id)).toEqual(['nov-event', 'dec-event', 'jan-event', 'apr-event']);
	});

	test('keeps parallel scroll prefetches alive instead of cancelling earlier adjacent chunks', async () => {
		const resolvers: Array<() => void> = [];
		let visibleEvents: CalendarModelEvent[] = [];
		let calendarEvents: CalendarModelEvent[] = [];

		const loader = createCalendarEventLoader(
			{
				isBrowser: () => true,
				getLocale: () => 'ko',
				errorFallback: () => 'error',
				holidayErrorFallback: () => 'holiday error',
				getCalendarEvents: () => calendarEvents,
				getVisibleEvents: () => visibleEvents,
				applyCalendarEventsChanges: (changes) => {
					calendarEvents = [
						...calendarEvents.filter((event) => !changes.delete.includes(event.id)),
						...changes.add
					];
				},
				triggerCalendarRender: () => {},
				setVisibleEvents: (events) => {
					visibleEvents = events;
				},
				setEventCount: () => {},
				setIsLoading: () => {},
				setErrorMessage: () => {},
				refreshSelectedMonthDateCell: () => {}
			},
			{
				fetchEvents: async (startDate) => {
					if (startDate.getFullYear() === 2026 && startDate.getMonth() === 8) {
						return [sampleEvent('dec', '2026-12-09T01:00:00+09:00', '2026-12-09T02:00:00+09:00')];
					}
					await new Promise<void>((resolve) => {
						resolvers.push(resolve);
					});
					const month = String(startDate.getMonth() + 1).padStart(2, '0');
					return [sampleEvent(`chunk-${startDate.getFullYear()}-${month}`, `${startDate.getFullYear()}-${month}-05T01:00:00+09:00`, `${startDate.getFullYear()}-${month}-05T02:00:00+09:00`)];
				},
				fetchHolidays: async () => ({ holidays: [], degraded: false })
			}
		);

		await loader.ensureRangeLoaded(new Date(2026, 8, 1), new Date(2027, 3, 1), new Date(2026, 11, 1), new Date(2027, 0, 1));
		// Trigger both a forward prefetch (Apr..Aug) and a backward prefetch (May..Sep) concurrently.
		const forward = loader.ensureRangeLoaded(new Date(2026, 9, 1), new Date(2027, 4, 1), new Date(2027, 0, 1), new Date(2027, 1, 1));
		const backward = loader.ensureRangeLoaded(new Date(2026, 7, 1), new Date(2027, 2, 1), new Date(2026, 10, 1), new Date(2026, 11, 1));
		expect(resolvers).toHaveLength(2);
		for (const resolve of resolvers) resolve();
		await Promise.all([forward, backward]);

		expect(visibleEvents.map((event) => event.id).sort()).toEqual(['chunk-2026-05', 'chunk-2027-04', 'dec']);
	});
});
