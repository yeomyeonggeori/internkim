import type { CalendarModelEvent as DayTaskEvent } from './calendar-event-model';
import { companyTimeZone } from '$lib/company/company-settings';
import { ToolRefused } from '$lib/public-api-call';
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

type CalendarEventLoaderContext = {
	isBrowser: () => boolean;
	getLocale: () => CalendarHolidayLocale;
	getCacheScope?: () => string;
	errorFallback: () => string;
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
	let isLoadPending = false;
	const loadedRanges = new Set<string>();

	function hasVisibleRange(): boolean {
		return visibleRange !== null;
	}

	async function loadEvents(startDate: Date, endDate: Date): Promise<void> {
		if (!context.isBrowser()) return;
		const requestID = (loadEventsRequestID += 1);
		const holidayRequestID = (loadHolidaysRequestID += 1);
		isLoadPending = true;
		visibleRange = { startDate, endDate };
		const rangeKey = `${startDate.getTime()}:${endDate.getTime()}`;
		const cacheScope = context.getCacheScope?.() ?? '';
		const cacheKey = `${rangeKey}:${context.getLocale()}`;
		const hasShownStoredRange = !loadedRanges.has(rangeKey) && showStoredRange(cacheScope, cacheKey, startDate, endDate);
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
			context.setIsInitialLoading?.(false);
			context.setIsLoading(false);
			context.afterRenderEvents?.(events);
			const holidayResult = await holidays;
			if (holidayRequestID !== loadHolidaysRequestID) return;
			if (!holidayResult.error) storeCalendarRange(cacheScope, cacheKey, { holidays: holidayResult.holidays });
			const holidayEvents = holidayResult.holidays.map(dayTaskEventFromCalendarHoliday);
			const currentEvents = context.getVisibleEvents();
			const staleHolidaysInRange = currentEvents.filter((event) => holidayInRange(event, startDate, endDate));
			if (holidayEvents.length > 0 || staleHolidaysInRange.length > 0) {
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
			if (holidayRequestID !== loadHolidaysRequestID) return;
			if (holidayResult.error || holidayResult.degraded) {
				context.setErrorMessage(context.holidayErrorFallback());
			}
		} catch (error) {
			if (requestID !== loadEventsRequestID) return;
			if (error instanceof ToolRefused && [401, 403].includes(error.status)) {
				loadedRanges.clear();
				forgetStoredCalendarRanges();
				publishEvents([]);
			}
			context.setErrorMessage(error instanceof Error ? error.message : context.errorFallback());
		} finally {
			if (requestID !== loadEventsRequestID) return;
			isLoadPending = false;
			context.setIsLoading(false);
			context.setIsInitialLoading?.(false);
		}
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

	function eventsOutsideRange(events: DayTaskEvent[], startDate: Date, endDate: Date): DayTaskEvent[] {
		return events.filter((event) => eventEndDate(event) <= startDate || eventStartDate(event) >= endDate);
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
		hasVisibleRange,
		invalidatePendingLoad,
		loadEvents,
		refreshCurrentRange,
		renderVisibleEvents
	};
}
