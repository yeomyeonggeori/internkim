import {
	deviceTimeZone,
	formatWallDate,
	instantOfWall,
	isValidTimeZone,
	shiftDay,
	wallDateTimeIn
} from '$lib/time';

export type NormalizedEventSpan = {
	isAllDay: boolean;
	endISO: string;
};

export function normalizedEventSpan(
	startISO: string,
	endISO: string,
	timeZone: string,
	isAllDay: boolean
): NormalizedEventSpan {
	const start = new Date(startISO);
	const end = new Date(endISO);
	if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
		return { isAllDay, endISO };
	}
	const zone = effectiveTimeZone(timeZone);
	if (!zone) return { isAllDay, endISO };

	const startParts = wallDateTimeIn(start, zone);
	const endParts = wallDateTimeIn(end, zone);
	const startDay = formatWallDate(startParts);
	const endDay = formatWallDate(endParts);

	const startsAtMidnight = startParts.hour === 0 && startParts.minute === 0 && startParts.second === 0;
	const endsAtMidnight = endParts.hour === 0 && endParts.minute === 0 && endParts.second === 0;
	const endsAtEndOfDay =
		endParts.hour === 23 && endParts.minute === 59 && (endParts.second === 0 || endParts.second === 59);

	if (startsAtMidnight && endsAtMidnight && endDay > startDay) {
		return { isAllDay: true, endISO };
	}
	if (startsAtMidnight && endsAtEndOfDay && endDay >= startDay) {
		const nextMidnight = instantOfWall(shiftDay(endDay, 1), '00:00', zone);
		return { isAllDay: true, endISO: nextMidnight ?? endISO };
	}
	return { isAllDay, endISO };
}

export function isLocalWholeDaySpan(start: Date, end: Date): { isAllDay: boolean; exclusiveEnd: Date } {
	if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
		return { isAllDay: false, exclusiveEnd: end };
	}
	const startDay = localDayKey(start);
	const endDay = localDayKey(end);
	const startsAtMidnight = start.getHours() === 0 && start.getMinutes() === 0 && start.getSeconds() === 0;
	const endsAtMidnight = end.getHours() === 0 && end.getMinutes() === 0 && end.getSeconds() === 0;
	const endsAtEndOfDay =
		end.getHours() === 23 && end.getMinutes() === 59 && (end.getSeconds() === 0 || end.getSeconds() === 59);

	if (startsAtMidnight && endsAtMidnight && endDay > startDay) {
		return { isAllDay: true, exclusiveEnd: new Date(end.getFullYear(), end.getMonth(), end.getDate()) };
	}
	if (startsAtMidnight && endsAtEndOfDay && endDay >= startDay) {
		return { isAllDay: true, exclusiveEnd: new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1) };
	}
	return { isAllDay: false, exclusiveEnd: end };
}

function effectiveTimeZone(timeZone: string): string {
	const trimmed = timeZone.trim();
	if (trimmed && trimmed !== 'Local' && isValidTimeZone(trimmed)) return trimmed;
	const local = deviceTimeZone();
	return local && isValidTimeZone(local) ? local : '';
}

function localDayKey(date: Date): string {
	const year = String(date.getFullYear()).padStart(4, '0');
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}
