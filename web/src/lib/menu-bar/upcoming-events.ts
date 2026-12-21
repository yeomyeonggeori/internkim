import { dayIn } from '$lib/time';

export type UpcomingEvent = {
	eventID: string;
	title: string;
	location: string;
	startsAt: string;
	endsAt: string;
	isWholeDay: boolean;
};

export const upcomingDaysShown = 7;

export function remainingEventsOf(events: UpcomingEvent[], now: Date, timeZone: string): UpcomingEvent[] {
	const today = dayIn(timeZone, now);
	const dayShown = (event: UpcomingEvent) => maximumDay(dayIn(timeZone, event.startsAt), today);
	return events
		.filter((event) => Date.parse(event.endsAt) > now.getTime())
		.sort((left, right) => dayShown(left).localeCompare(dayShown(right)) || byStart(left, right));
}

export function dayShownOf(event: UpcomingEvent, now: Date, timeZone: string): string {
	return maximumDay(dayIn(timeZone, event.startsAt), dayIn(timeZone, now));
}

export function minutesBetween(from: string | Date, to: string | Date): number {
	return Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000));
}

function maximumDay(left: string, right: string): string {
	return left > right ? left : right;
}

function byStart(left: UpcomingEvent, right: UpcomingEvent): number {
	if (left.isWholeDay !== right.isWholeDay) return left.isWholeDay ? 1 : -1;
	return Date.parse(left.startsAt) - Date.parse(right.startsAt);
}
