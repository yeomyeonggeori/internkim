import type { CalendarGridDayEntry, CalendarGridSpan, CalendarGridWeekLayout } from './calendar-grid-layout';

export const calendarMonthMinimumDayRowCount = 1;
export const calendarMonthDefaultDayRowCount = 3;
export const calendarMonthMaximumDayRowCount = 6;
export const calendarMonthMinimumWeekCount = 4;
export const calendarMonthMaximumWeekCount = 6;
export const calendarMonthEventRowHeightPixels = 18;
export const calendarMonthEventRowGapPixels = 1;
export const calendarMonthEventLaneHeightPixels = calendarMonthEventRowHeightPixels + calendarMonthEventRowGapPixels;
const calendarMonthCellChromeHeightPixels = 37;
const calendarMonthComfortableDayRowCount = 4;

export type CalendarMonthDayRows = {
	spanLaneCount: number;
	visibleTimedEntries: CalendarGridDayEntry[];
	hiddenCount: number;
};

export function calendarMonthHeightForDayRowCount(rowCount: number): number {
	const clamped = Math.max(calendarMonthMinimumDayRowCount, Math.floor(rowCount));
	return (
		calendarMonthCellChromeHeightPixels +
		clamped * calendarMonthEventRowHeightPixels +
		(clamped - 1) * calendarMonthEventRowGapPixels
	);
}

export const calendarMonthMinimumComfortableWeekHeightPixels = calendarMonthHeightForDayRowCount(
	calendarMonthComfortableDayRowCount
);

export function calendarMonthVisibleWeekCountForHeight(viewportHeightPixels: number): number {
	if (!Number.isFinite(viewportHeightPixels) || viewportHeightPixels <= 0) return calendarMonthMaximumWeekCount;
	const fittingWeeks = Math.floor(viewportHeightPixels / calendarMonthMinimumComfortableWeekHeightPixels);
	return Math.min(calendarMonthMaximumWeekCount, Math.max(calendarMonthMinimumWeekCount, fittingWeeks));
}

export function calendarMonthDayRowCountForHeight(weekHeightPixels: number): number {
	if (!Number.isFinite(weekHeightPixels) || weekHeightPixels <= 0) return calendarMonthDefaultDayRowCount;
	const availableHeightPixels = weekHeightPixels - calendarMonthCellChromeHeightPixels;
	const fittingRows = Math.floor((availableHeightPixels + calendarMonthEventRowGapPixels) / calendarMonthEventLaneHeightPixels);
	return Math.min(calendarMonthMaximumDayRowCount, Math.max(calendarMonthMinimumDayRowCount, fittingRows));
}

function spanCoversDay(span: CalendarGridSpan, dayIndex: number): boolean {
	return dayIndex >= span.startColumn && dayIndex < span.startColumn + span.columnCount;
}

function dayHasOverflowBeyondLastLane(layout: CalendarGridWeekLayout, dayIndex: number, maxRowCount: number): boolean {
	if (layout.spans.some((span) => span.lane >= maxRowCount && spanCoversDay(span, dayIndex))) return true;
	return layout.timedEntries.some((entry) => entry.dayIndex === dayIndex);
}

export function isCalendarMonthSpanVisible(
	span: CalendarGridSpan,
	layout: CalendarGridWeekLayout,
	maxRowCount: number = calendarMonthDefaultDayRowCount
): boolean {
	if (span.lane >= maxRowCount) return false;
	if (span.lane < maxRowCount - 1) return true;
	for (let offset = 0; offset < span.columnCount; offset += 1) {
		if (dayHasOverflowBeyondLastLane(layout, span.startColumn + offset, maxRowCount)) return false;
	}
	return true;
}

export function calendarMonthVisibleSpans(
	layout: CalendarGridWeekLayout,
	maxRowCount: number = calendarMonthDefaultDayRowCount
): CalendarGridSpan[] {
	return layout.spans.filter((span) => isCalendarMonthSpanVisible(span, layout, maxRowCount));
}

export function calendarMonthVisibleLaneCount(
	layout: CalendarGridWeekLayout,
	maxRowCount: number = calendarMonthDefaultDayRowCount
): number {
	const highestVisibleLane = calendarMonthVisibleSpans(layout, maxRowCount).reduce(
		(count, span) => Math.max(count, span.lane + 1),
		0
	);
	return Math.min(highestVisibleLane, Math.max(0, maxRowCount - 1));
}

export function calendarMonthDayRows(
	layout: CalendarGridWeekLayout,
	dayIndex: number,
	maxRowCount: number = calendarMonthDefaultDayRowCount
): CalendarMonthDayRows {
	const daySpans = layout.spans.filter((span) => spanCoversDay(span, dayIndex));
	const visibleSpans = daySpans.filter((span) => isCalendarMonthSpanVisible(span, layout, maxRowCount));
	const hiddenSpanCount = daySpans.length - visibleSpans.length;
	const spanLaneCount = visibleSpans.reduce((count, span) => Math.max(count, span.lane + 1), 0);
	const timedEntries = layout.timedEntries.filter((entry) => entry.dayIndex === dayIndex);
	const availableRowCount = Math.max(0, maxRowCount - spanLaneCount);
	if (hiddenSpanCount === 0 && timedEntries.length <= availableRowCount) {
		return { spanLaneCount, visibleTimedEntries: timedEntries, hiddenCount: 0 };
	}
	const visibleTimedCount = Math.max(0, availableRowCount - 1);
	return {
		spanLaneCount,
		visibleTimedEntries: timedEntries.slice(0, visibleTimedCount),
		hiddenCount: hiddenSpanCount + timedEntries.length - visibleTimedCount
	};
}
