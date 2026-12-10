export {
	monthRangePreviewSegmentsFromSelection,
	orderedDateKeys,
	type MonthRangePreviewSegment
} from './calendar-month-range-preview-segments';

export type MonthRangeSelection = {
	pointerID: number;
	startDateKey: string;
	endDateKey: string;
	startClientX: number;
	startClientY: number;
	hasMoved: boolean;
};
