export type TodayEvent = {
	eventID: string;
	title: string;
	location: string;
	startsAt: string;
	endsAt: string;
	isWholeDay: boolean;
};

export function remainingEventsOf(events: TodayEvent[], now: Date): TodayEvent[] {
	return events.filter((event) => Date.parse(event.endsAt) > now.getTime()).sort(byStart);
}

export function hasStarted(event: TodayEvent, now: Date): boolean {
	return Date.parse(event.startsAt) <= now.getTime();
}

export function minutesBetween(from: string | Date, to: string | Date): number {
	return Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000));
}

function byStart(left: TodayEvent, right: TodayEvent): number {
	if (left.isWholeDay !== right.isWholeDay) return left.isWholeDay ? 1 : -1;
	return Date.parse(left.startsAt) - Date.parse(right.startsAt);
}
