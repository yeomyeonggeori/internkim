import type { CalendarEventsChangedMessage, CalendarOpenSettingsMessage, CalendarViewMessage, CalendarViewValue, CalendarVisibleDateMessage } from './calendar-navigation-message';
import { calendarDateStorageKey, calendarViewStorageKey } from './calendar-storage-keys';
import { localDateKey } from '$lib/local-day';

export const calendarRefresh = $state({ ticks: 0 });
export const calendarNavigation = $state({ dateKey: '' });

export const calendarChannelName = 'internkim-calendar';

export function broadcastCalendarVisibleDate(date: Date) {
	if (typeof window === 'undefined') return;
	window.localStorage.setItem(calendarDateStorageKey, date.toISOString());
	window.parent.postMessage(
		{
			type: 'calendar-visible-date',
			dateKey: localDateKey(date)
		} satisfies CalendarVisibleDateMessage,
		window.location.origin
	);
}

export function broadcastCalendarView(view: CalendarViewValue) {
	if (typeof window === 'undefined') return;
	window.localStorage.setItem(calendarViewStorageKey, view);
	window.parent.postMessage(
		{
			type: 'calendar-view',
			view
		} satisfies CalendarViewMessage,
		window.location.origin
	);
}

export function broadcastCalendarEventsChanged() {
	if (typeof window === 'undefined') return;
	window.parent.postMessage(
		{
			type: 'calendar-events-changed'
		} satisfies CalendarEventsChangedMessage,
		window.location.origin
	);
}

export function requestCalendarSettingsOpen() {
	if (typeof window === 'undefined') return;
	window.parent.postMessage(
		{
			type: 'calendar-open-settings'
		} satisfies CalendarOpenSettingsMessage,
		window.location.origin
	);
}

