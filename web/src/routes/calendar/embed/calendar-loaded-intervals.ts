export type CalendarTimeInterval = {
	start: number;
	end: number;
};

export function mergeCalendarTimeIntervals(intervals: readonly CalendarTimeInterval[]): CalendarTimeInterval[] {
	const valid = intervals
		.filter((interval) => Number.isFinite(interval.start) && Number.isFinite(interval.end) && interval.end > interval.start)
		.sort((first, second) => first.start - second.start || first.end - second.end);
	if (valid.length === 0) return [];
	const merged: CalendarTimeInterval[] = [{ ...valid[0] }];
	for (let index = 1; index < valid.length; index += 1) {
		const next = valid[index];
		const last = merged[merged.length - 1];
		if (next.start <= last.end) {
			last.end = Math.max(last.end, next.end);
			continue;
		}
		merged.push({ ...next });
	}
	return merged;
}

export function uncoveredCalendarTimeIntervals(
	covered: readonly CalendarTimeInterval[],
	start: number,
	end: number
): CalendarTimeInterval[] {
	if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
	const merged = mergeCalendarTimeIntervals(covered);
	const uncovered: CalendarTimeInterval[] = [];
	let cursor = start;
	for (const interval of merged) {
		if (interval.end <= cursor) continue;
		if (interval.start >= end) break;
		if (interval.start > cursor) uncovered.push({ start: cursor, end: Math.min(interval.start, end) });
		cursor = Math.max(cursor, interval.end);
		if (cursor >= end) break;
	}
	if (cursor < end) uncovered.push({ start: cursor, end });
	return uncovered;
}

export function isCalendarTimeIntervalCovered(
	covered: readonly CalendarTimeInterval[],
	start: number,
	end: number
): boolean {
	if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return true;
	return uncoveredCalendarTimeIntervals(covered, start, end).length === 0;
}

export function hasCalendarTimeIntervalOverlap(
	covered: readonly CalendarTimeInterval[],
	start: number,
	end: number
): boolean {
	if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return false;
	return covered.some((interval) => interval.end > start && interval.start < end);
}

export function expandedCalendarPrefetchInterval(
	gap: CalendarTimeInterval,
	requestedStart: number,
	requestedEnd: number,
	extraMonths = 3
): CalendarTimeInterval {
	if (extraMonths <= 0 || gap.end <= gap.start) return { ...gap };
	if (gap.start === requestedStart && gap.end < requestedEnd) {
		const startDate = new Date(gap.start);
		return {
			start: new Date(startDate.getFullYear(), startDate.getMonth() - extraMonths, 1).getTime(),
			end: gap.end
		};
	}
	if (gap.end === requestedEnd && gap.start > requestedStart) {
		const endDate = new Date(gap.end);
		return {
			start: gap.start,
			end: new Date(endDate.getFullYear(), endDate.getMonth() + extraMonths, 1).getTime()
		};
	}
	return { ...gap };
}
