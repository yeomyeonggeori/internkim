import type { DraftPopoverAnchor } from './calendar-draft-popover-state';

export type TimelineRangeSelection = {
	pointerID: number;
	startClientX: number;
	startClientY: number;
	startDate: Date;
	currentDate: Date;
	currentAnchor: DraftPopoverAnchor;
	hasMoved: boolean;
};
