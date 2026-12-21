import type { CalendarModelEvent as DayTaskEvent } from './calendar-event-model';
import { companyTimeZone } from '$lib/company/company-settings';
import { ToolRefused } from '$lib/public-api-call';
import { userFacingFailure } from '$lib/user-facing-failure';
import {
	dayTaskEventFromCalendarEvent,
	dayTaskEventFromCalendarHoliday,
	eventEndDate,
	eventStartDate
} from './calendar-event-mapping';
import { fetchCalendarEvents } from './calendar-event-persistence';
import {
	fetchCalendarHolidays,
	type CalendarHolidayLocale
} from './calendar-holiday-persistence';
import { forgetStoredCalendarRanges, readStoredCalendarRange, storeCalendarRange } from './calendar-range-cache';
import {
	expandedCalendarPrefetchInterval,
	hasCalendarTimeIntervalOverlap,
	isCalendarTimeIntervalCovered,
	mergeCalendarTimeIntervals,
	uncoveredCalendarTimeIntervals,
	type CalendarTimeInterval
} from './calendar-loaded-intervals';

type CalendarEventLoaderContext = {
	isBrowser: () => boolean;
	getLocale: () => CalendarHolidayLocale;
	getCacheScope?: () => string;
	errorFallback: () => string;
	accessDeniedFallback?: () => string;
	holidayErrorFallback: () => string;
	getCalendarEvents: () => DayTaskEvent[];
	getVisibleEvents: () => DayTaskEvent[];
	applyCalendarEventsChanges: (changes: { delete: string[]; add: DayTaskEvent[] }) => void;
	triggerCalendarRender: () => void;
	setVisibleEvents: (events: DayTaskEvent[]) => void;
	setEventCount: (eventCount: number) => void;
	setIsLoading: (isLoading: boolean) => void;
	setIsInitialLoading?: (isLoading: boolean) => void;
	setErrorMessage: (message: string) => void;
	refreshSelectedMonthDateCell: () => void;
	preservedLocalEvents?: () => DayTaskEvent[];
	shouldPreserveLocalEvent?: (event: DayTaskEvent) => boolean;
	afterRenderEvents?: (events: DayTaskEvent[]) => void;
};

export type CalendarEventLoader = {
	ensureRangeLoaded: (startDate: Date, endDate: Date, activeStartDate?: Date, activeEndDate?: Date) => Promise<void>;
	hasVisibleRange: () => boolean;
	invalidatePendingLoad: (preserveHolidays?: boolean) => void;
	loadEvents: (startDate: Date, endDate: Date) => Promise<void>;
	refreshCurrentRange: () => Promise<void>;
	renderVisibleEvents: (events: DayTaskEvent[]) => void;
};

type CalendarEventLoaderDependencies = {
	fetchEvents: typeof fetchCalendarEvents;
	fetchHolidays: typeof fetchCalendarHolidays;
};

export function createCalendarEventLoader(
	context: CalendarEventLoaderContext,
	dependencies: Partial<CalendarEventLoaderDependencies> = {}
): CalendarEventLoader {
	let visibleRange: { startDate: Date; endDate: Date } | null = null;
	let loadEventsRequestID = 0;
	let loadHolidaysRequestID = 0;
	let invalidationGeneration = 0;
	let isLoadPending = false;
	const loadedRanges = new Set<string>();
	let coveredLocale: CalendarHolidayLocale | null = null;
	let coveredIntervals: CalendarTimeInterval[] = [];
	let inFlightIntervals: CalendarTimeInterval[] = [];

	function syncLocaleCoverage(): void {
		const locale = context.getLocale();
		if (coveredLocale === locale) return;
		coveredLocale = locale;
		coveredIntervals = [];
		inFlightIntervals = [];
	}

	function hasVisibleRange(): boolean {
		return visibleRange !== null;
	}

	async function ensureRangeLoaded(
		startDate: Date,
		endDate: Date,
		activeStartDate: Date = startDate,
		activeEndDate: Date = endDate
	): Promise<void> {
		if (!context.isBrowser()) return;
		syncLocaleCoverage();
		visibleRange = { startDate, endDate };
		const activeCovered = isCalendarTimeIntervalCovered(
			coveredIntervals,
			activeStartDate.getTime(),
			activeEndDate.getTime()
		);
		if (!activeCovered) {
			await loadEvents(startDate, endDate);
			return;
		}
		const knownIntervals = mergeCalendarTimeIntervals([...coveredIntervals, ...inFlightIntervals]);
		const rawGaps = uncoveredCalendarTimeIntervals(knownIntervals, startDate.getTime(), endDate.getTime());
		if (rawGaps.length === 0) return;
		const chunks: CalendarTimeInterval[] = [];
		let scheduled = knownIntervals;
		for (const rawGap of rawGaps) {
			const expanded = expandedCalendarPrefetchInterval(rawGap, startDate.getTime(), endDate.getTime());
			for (const chunk of uncoveredCalendarTimeIntervals(scheduled, expanded.start, expanded.end)) {
				chunks.push(chunk);
				scheduled = mergeCalendarTimeIntervals([...scheduled, chunk]);
			}
		}
		if (chunks.length === 0) return;
		const generation = invalidationGeneration;
		const locale = context.getLocale();
		await Promise.all(chunks.map((chunk) => prefetchInterval(chunk, generation, locale)));
	}

	async function prefetchInterval(
		interval: CalendarTimeInterval,
		generation: number,
		locale: CalendarHolidayLocale
	): Promise<void> {
		inFlightIntervals = [...inFlightIntervals, interval];
		const startDate = new Date(interval.start);
		const endDate = new Date(interval.end);
		let timeZone: Promise<string> | undefined;
		const sharedTimeZone = () => timeZone ??= companyTimeZone();
		try {
			const holidays = Promise.resolve().then(() => dependencies.fetchHolidays
				? dependencies.fetchHolidays(startDate, endDate, locale)
				: fetchCalendarHolidays(startDate, endDate, locale, sharedTimeZone()))
				.then((result) => ({ ...result, error: null }))
				.catch((error: unknown) => ({ holidays: [], degraded: false, error }));
			const calendarEvents = await (dependencies.fetchEvents
				? dependencies.fetchEvents(startDate, endDate)
				: fetchCalendarEvents(startDate, endDate, sharedTimeZone()));
			if (generation !== invalidationGeneration || locale !== context.getLocale()) return;
			const events = mergePreservedLocalEvents(calendarEvents.map(dayTaskEventFromCalendarEvent));
			const existingEvents = context.getVisibleEvents();
			const staleEventIDs = context
				.getCalendarEvents()
				.filter((event) => !holidayInRange(event, startDate, endDate) && !isEventOutsideRange(event, startDate, endDate))
				.map((event) => event.id);
			const mergedEvents = uniqueEventsByID([
				...eventsOutsideRange(existingEvents, startDate, endDate),
				...existingEvents.filter((event) => holidayInRange(event, startDate, endDate)),
				...events
			]);
			context.setVisibleEvents(mergedEvents);
			context.setEventCount(mergedEvents.length);
			context.applyCalendarEventsChanges({ delete: staleEventIDs, add: events });
			context.triggerCalendarRender();
			context.refreshSelectedMonthDateCell();
			coveredIntervals = mergeCalendarTimeIntervals([...coveredIntervals, interval]);
			context.afterRenderEvents?.(events);
			const holidayResult = await holidays;
			if (generation !== invalidationGeneration || locale !== context.getLocale()) return;
			const holidayEvents = holidayResult.holidays.map(dayTaskEventFromCalendarHoliday);
			mergeHolidaysIntoRange(startDate, endDate, holidayEvents);
			if (holidayResult.error || holidayResult.degraded) {
				context.setErrorMessage(context.holidayErrorFallback());
			}
		} catch (error) {
			if (generation !== invalidationGeneration) return;
			if (error instanceof ToolRefused && [401, 403].includes(error.status)) {
				loadedRanges.clear();
				coveredIntervals = [];
				inFlightIntervals = [];
				forgetStoredCalendarRanges();
				publishEvents([]);
				context.setErrorMessage(failureWording('the calendar was refused while extending its range', error));
			}
		} finally {
			inFlightIntervals = inFlightIntervals.filter((candidate) => candidate !== interval);
		}
	}

	function failureWording(reason: string, error: unknown): string {
		return userFacingFailure(reason, error, { failed: context.errorFallback(), denied: context.accessDeniedFallback?.() });
	}

	async function loadEvents(startDate: Date, endDate: Date): Promise<void> {
		if (!context.isBrowser()) return;
		syncLocaleCoverage();
		const requestID = (loadEventsRequestID += 1);
		const holidayRequestID = (loadHolidaysRequestID += 1);
		isLoadPending = true;
		visibleRange = { startDate, endDate };
		const rangeKey = `${startDate.getTime()}:${endDate.getTime()}`;
		const cacheScope = context.getCacheScope?.() ?? '';
		const cacheKey = `${rangeKey}:${context.getLocale()}`;
		const hasLiveOverlap = hasCalendarTimeIntervalOverlap(coveredIntervals, startDate.getTime(), endDate.getTime());
		const hasShownStoredRange = !loadedRanges.has(rangeKey) && !hasLiveOverlap && showStoredRange(cacheScope, cacheKey, startDate, endDate);
		context.setIsInitialLoading?.(!loadedRanges.has(rangeKey) && !hasShownStoredRange);
		context.setIsLoading(true);
		context.setErrorMessage('');
		let timeZone: Promise<string> | undefined;
		const sharedTimeZone = () => timeZone ??= companyTimeZone();
		try {
			const holidays = Promise.resolve().then(() => dependencies.fetchHolidays
				? dependencies.fetchHolidays(startDate, endDate, context.getLocale())
				: fetchCalendarHolidays(startDate, endDate, context.getLocale(), sharedTimeZone()))
				.then((result) => ({ ...result, error: null }))
				.catch((error: unknown) => ({ holidays: [], degraded: false, error }));
			const calendarEvents = await (dependencies.fetchEvents
				? dependencies.fetchEvents(startDate, endDate)
				: fetchCalendarEvents(startDate, endDate, sharedTimeZone()));
			if (requestID !== loadEventsRequestID) return;
			storeCalendarRange(cacheScope, cacheKey, { events: calendarEvents });
			const events = mergePreservedLocalEvents(calendarEvents.map(dayTaskEventFromCalendarEvent));
			const existingEvents = context.getVisibleEvents();
			const mergedEvents = uniqueEventsByID([
				...eventsOutsideRange(existingEvents, startDate, endDate),
				...existingEvents.filter((event) => holidayInRange(event, startDate, endDate)),
				...events
			]);
			publishEvents(mergedEvents);
			loadedRanges.add(rangeKey);
			coveredIntervals = mergeCalendarTimeIntervals([
				...coveredIntervals,
				{ start: startDate.getTime(), end: endDate.getTime() }
			]);
			context.setIsInitialLoading?.(false);
			context.setIsLoading(false);
			context.afterRenderEvents?.(events);
			const holidayResult = await holidays;
			if (holidayRequestID !== loadHolidaysRequestID) return;
			if (!holidayResult.error) storeCalendarRange(cacheScope, cacheKey, { holidays: holidayResult.holidays });
			const holidayEvents = holidayResult.holidays.map(dayTaskEventFromCalendarHoliday);
			mergeHolidaysIntoRange(startDate, endDate, holidayEvents);
			if (holidayRequestID !== loadHolidaysRequestID) return;
			if (holidayResult.error || holidayResult.degraded) {
				context.setErrorMessage(context.holidayErrorFallback());
			}
		} catch (error) {
			if (requestID !== loadEventsRequestID) return;
			if (error instanceof ToolRefused && [401, 403].includes(error.status)) {
				loadedRanges.clear();
				coveredIntervals = [];
				inFlightIntervals = [];
				invalidationGeneration += 1;
				forgetStoredCalendarRanges();
				publishEvents([]);
			}
			context.setErrorMessage(failureWording('the calendar could not load its events', error));
		} finally {
			if (requestID !== loadEventsRequestID) return;
			isLoadPending = false;
			context.setIsLoading(false);
			context.setIsInitialLoading?.(false);
		}
	}

	function mergeHolidaysIntoRange(startDate: Date, endDate: Date, holidayEvents: DayTaskEvent[]): void {
		const currentEvents = context.getVisibleEvents();
		const staleHolidaysInRange = currentEvents.filter((event) => holidayInRange(event, startDate, endDate));
		if (holidayEvents.length === 0 && staleHolidaysInRange.length === 0) return;
		const holidayIDSet = new Set(holidayEvents.map((event) => event.id));
		const calendarHolidaysToReplace = context
			.getCalendarEvents()
			.filter((event) => holidayInRange(event, startDate, endDate) || holidayIDSet.has(event.id));
		const nextVisibleEvents = uniqueEventsByID([
			...currentEvents.filter((event) => !holidayInRange(event, startDate, endDate)),
			...holidayEvents
		]);
		const isUnchanged =
			sameHolidaySet(staleHolidaysInRange, holidayEvents) &&
			sameHolidaySet(calendarHolidaysToReplace, holidayEvents);
		if (!isUnchanged) {
			const deleteIDs = Array.from(
				new Set([
					...staleHolidaysInRange.map((event) => event.id),
					...calendarHolidaysToReplace.map((event) => event.id)
				])
			);
			publishHolidayChanges(nextVisibleEvents, deleteIDs, holidayEvents);
		}
		context.afterRenderEvents?.(holidayEvents);
	}

	function showStoredRange(cacheScope: string, cacheKey: string, startDate: Date, endDate: Date): boolean {
		const stored = readStoredCalendarRange(cacheScope, cacheKey);
		if (!stored) return false;
		const existingEvents = context.getVisibleEvents();
		publishEvents(uniqueEventsByID([
			...eventsOutsideRange(existingEvents, startDate, endDate),
			...mergePreservedLocalEvents(stored.events.map(dayTaskEventFromCalendarEvent)),
			...stored.holidays.map(dayTaskEventFromCalendarHoliday)
		]));
		return true;
	}

	function publishEvents(events: DayTaskEvent[]): void {
		context.setVisibleEvents(events);
		context.setEventCount(events.length);
		replaceCalendarEvents(events);
	}

	function publishHolidayChanges(
		visibleEvents: DayTaskEvent[],
		deleteHolidayIDs: string[],
		addHolidays: DayTaskEvent[]
	): void {
		context.setVisibleEvents(visibleEvents);
		context.setEventCount(visibleEvents.length);
		context.applyCalendarEventsChanges({
			delete: deleteHolidayIDs,
			add: addHolidays
		});
		context.triggerCalendarRender();
		context.refreshSelectedMonthDateCell();
	}

	function sameHolidaySet(existing: DayTaskEvent[], next: DayTaskEvent[]): boolean {
		if (existing.length !== next.length) return false;
		const byID = new Map(existing.map((event) => [event.id, event]));
		for (const candidate of next) {
			const previous = byID.get(candidate.id);
			if (!previous) return false;
			if (
				previous.title !== candidate.title ||
				previous.calendarId !== candidate.calendarId ||
				previous.allDay !== candidate.allDay ||
				eventStartDate(previous).getTime() !== eventStartDate(candidate).getTime() ||
				eventEndDate(previous).getTime() !== eventEndDate(candidate).getTime()
			) {
				return false;
			}
		}
		return true;
	}

	function invalidatePendingLoad(preserveHolidays = false): void {
		invalidationGeneration += 1;
		inFlightIntervals = [];
		if (!preserveHolidays) loadHolidaysRequestID += 1;
		if (!isLoadPending) return;
		loadEventsRequestID += 1;
		isLoadPending = false;
		context.setIsLoading(false);
		context.setIsInitialLoading?.(false);
	}

	function holidayInRange(event: DayTaskEvent, startDate: Date, endDate: Date): boolean {
		return event.calendarId === 'holidays' && eventStartDate(event) >= startDate && eventStartDate(event) < endDate;
	}

	async function refreshCurrentRange(): Promise<void> {
		if (!visibleRange) return;
		coveredIntervals = [];
		inFlightIntervals = [];
		invalidationGeneration += 1;
		await loadEvents(visibleRange.startDate, visibleRange.endDate);
	}

	function renderVisibleEvents(events: DayTaskEvent[]): void {
		if (!visibleRange) return;
		replaceCalendarEvents(events);
	}

	function replaceCalendarEvents(events: DayTaskEvent[]): void {
		const eventIDs = context.getCalendarEvents().map((event) => event.id);
		context.applyCalendarEventsChanges({
			delete: eventIDs,
			add: events
		});
		context.triggerCalendarRender();
		context.refreshSelectedMonthDateCell();
	}

	function isEventOutsideRange(event: DayTaskEvent, startDate: Date, endDate: Date): boolean {
		return eventEndDate(event) <= startDate || eventStartDate(event) >= endDate;
	}

	function eventsOutsideRange(events: DayTaskEvent[], startDate: Date, endDate: Date): DayTaskEvent[] {
		return events.filter((event) => isEventOutsideRange(event, startDate, endDate));
	}

	function mergePreservedLocalEvents(events: DayTaskEvent[]): DayTaskEvent[] {
		const preservedEvents = [
			...(context.preservedLocalEvents?.() ?? []),
			...context.getCalendarEvents().filter((event) => context.shouldPreserveLocalEvent?.(event) ?? false)
		];
		if (preservedEvents.length === 0) return events;
		const remoteEventIDs = new Set(events.map((event) => event.id));
		const uniquePreservedEvents = preservedEvents.filter((event) => !remoteEventIDs.has(event.id));
		return [...events, ...uniqueEventsByID(uniquePreservedEvents)];
	}

	function uniqueEventsByID(events: DayTaskEvent[]): DayTaskEvent[] {
		const eventsByID = new Map(events.map((event) => [event.id, event]));
		return Array.from(eventsByID.values());
	}

	return {
		ensureRangeLoaded,
		hasVisibleRange,
		invalidatePendingLoad,
		loadEvents,
		refreshCurrentRange,
		renderVisibleEvents
	};
}
