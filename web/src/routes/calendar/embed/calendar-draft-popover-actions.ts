import type { CalendarModelEvent as DayTaskEvent } from './calendar-event-model';
import type { CalendarEventActions } from './calendar-event-actions';
import {
	draftPopoverStateFromEvent,
	type DraftPopoverAnchor,
	type DraftPopoverMode,
	type DraftPopoverState
} from './calendar-draft-popover-state';
import {
	recentCalendarEventAnchorForID
} from './calendar-event-anchor-capture';
import {
	anchorFromElement,
	calendarEventAnchorForEventID,
	clearDraftPopoverElementMotion,
	genericEventAnchorForEventID,
	monthDateAnchor,
	shouldShowInitialPopover
} from './calendar-draft-popover-anchor';
import { createCalendarDraftPopoverPersistence } from './calendar-draft-popover-persistence';
import type { MonthRangeSelection } from './calendar-month-range-action';

export type CalendarDraftPopoverActions = {
	createQuickDraftPopover: (event: MouseEvent | null) => void;
	openAllDaySingleDraftPopover: (dateKey: string, anchor?: DraftPopoverAnchor | null) => void;
	openMonthSingleDayDraftPopover: (dateKey: string, anchor?: DraftPopoverAnchor | null) => void;
	openMonthRangeDraftPopover: (selection: MonthRangeSelection, anchor?: DraftPopoverAnchor | null) => void;
	openTimelineSingleDraftPopover: (startDate: Date, anchor: DraftPopoverAnchor) => void;
	openTimelineRangeDraftPopover: (firstDate: Date, secondDate: Date, anchor: DraftPopoverAnchor) => void;
	openEventDraftPopover: (event: DayTaskEvent, mode: DraftPopoverMode, anchor?: DraftPopoverAnchor | null) => void;
	updateDraftPopover: (changes: Partial<DraftPopoverState>) => void;
	saveDraftPopover: () => Promise<void>;
	cancelDraftPopover: () => Promise<void>;
	deleteDraftPopover: () => Promise<void>;
};

type CalendarDraftPopoverActionsContext = {
	eventActions: CalendarEventActions;
	untitledEventTitle: () => string;
	getDraftPopover: () => DraftPopoverState | null;
	setDraftPopover: (popover: DraftPopoverState | null) => void;
	getCalendarEvents: () => DayTaskEvent[];
	getStageElement: () => HTMLElement | null;
	selectEvent: (eventID: string) => void;
	replaceLocalEvent: (event: DayTaskEvent) => void;
};

const renderedEventAnchorRetryDelay = 50;
const renderedEventAnchorRetryLimit = 30;

export function createCalendarDraftPopoverActions(
	context: CalendarDraftPopoverActionsContext
): CalendarDraftPopoverActions {
	const persistence = createCalendarDraftPopoverPersistence(context);

	function createQuickDraftPopover(event: MouseEvent | null): void {
		const draftEvent = context.eventActions.createQuickEvent();
		openDraftPopoverForEvent(draftEvent, 'create', event ? anchorFromElement(event.currentTarget) : null, false);
	}

	function openMonthSingleDayDraftPopover(dateKey: string, anchor: DraftPopoverAnchor | null = null): void {
		const draftEvent = context.eventActions.createMonthSingleDayEvent(dateKey);
		if (!draftEvent) return;
		openDraftPopoverForEvent(draftEvent, 'create', anchor ?? monthDateAnchor(context.getStageElement(), dateKey), true);
	}

	function openAllDaySingleDraftPopover(dateKey: string, anchor: DraftPopoverAnchor | null = null): void {
		const draftEvent = context.eventActions.createAllDaySingleEvent(dateKey);
		if (!draftEvent) return;
		openDraftPopoverForEvent(draftEvent, 'create', anchor ?? monthDateAnchor(context.getStageElement(), dateKey), true);
	}

	function openMonthRangeDraftPopover(selection: MonthRangeSelection, anchor: DraftPopoverAnchor | null = null): void {
		const draftEvent = context.eventActions.createMonthRangeEvent(selection);
		openDraftPopoverForEvent(draftEvent, 'create', anchor ?? monthDateAnchor(context.getStageElement(), selection.endDateKey), true);
	}

	function openTimelineSingleDraftPopover(startDate: Date, anchor: DraftPopoverAnchor): void {
		const draftEvent = context.eventActions.createTimelineSingleEvent(startDate);
		if (!draftEvent) return;
		openDraftPopoverForEvent(draftEvent, 'create', anchor, true);
	}

	function openTimelineRangeDraftPopover(firstDate: Date, secondDate: Date, anchor: DraftPopoverAnchor): void {
		const draftEvent = context.eventActions.createTimelineRangeEvent(firstDate, secondDate);
		if (!draftEvent) return;
		openDraftPopoverForEvent(draftEvent, 'create', anchor, true);
	}

	function openEventDraftPopover(event: DayTaskEvent, mode: DraftPopoverMode, anchor: DraftPopoverAnchor | null = null): void {
		const eventAnchor = calendarEventAnchorForEventID(context.getStageElement(), event.id, anchor) ?? anchor ?? recentCalendarEventAnchorForID(event.id);
		openDraftPopoverForEvent(event, mode, eventAnchor, false);
	}

	function updateDraftPopover(changes: Partial<DraftPopoverState>): void {
		const popover = context.getDraftPopover();
		if (!popover) return;
		context.setDraftPopover({ ...popover, ...changes });
	}

	function openDraftPopoverForEvent(
		event: DayTaskEvent,
		mode: DraftPopoverMode,
		anchor: DraftPopoverAnchor | null,
		shouldWaitForRenderedAnchor: boolean
	): void {
		if (mode === 'create') context.selectEvent(event.id);
		context.setDraftPopover(draftPopoverStateFromEvent(event, mode, anchor, context.getStageElement()));
		if (shouldWaitForRenderedAnchor || !anchor) {
			scheduleRenderedEventPopoverPosition(event.id, mode, anchor, 0);
		}
	}

	function scheduleRenderedEventPopoverPosition(
		eventID: string,
		mode: DraftPopoverMode,
		anchor: DraftPopoverAnchor | null,
		attempt: number
	): void {
		window.setTimeout(() => {
			updateRenderedEventPopoverPosition(eventID, mode, anchor, attempt);
		}, renderedEventAnchorRetryDelay);
	}

	function updateRenderedEventPopoverPosition(
		eventID: string,
		mode: DraftPopoverMode,
		anchor: DraftPopoverAnchor | null,
		attempt: number
	): void {
		const popover = context.getDraftPopover();
		if (!popover || popover.eventID !== eventID) return;
		const renderedEventAnchor =
			mode === 'edit'
				? (calendarEventAnchorForEventID(context.getStageElement(), eventID, anchor) ?? anchor)
				: (calendarEventAnchorForEventID(context.getStageElement(), eventID, anchor) ??
					genericEventAnchorForEventID(context.getStageElement(), eventID));
		if (!renderedEventAnchor) {
			if (attempt < renderedEventAnchorRetryLimit) {
				scheduleRenderedEventPopoverPosition(eventID, mode, anchor, attempt + 1);
			}
			return;
		}
		context.setDraftPopover({ ...popover, anchor: renderedEventAnchor });
	}

	return {
		createQuickDraftPopover,
		openAllDaySingleDraftPopover,
		openMonthSingleDayDraftPopover,
		openMonthRangeDraftPopover,
		openTimelineSingleDraftPopover,
		openTimelineRangeDraftPopover,
		openEventDraftPopover,
		updateDraftPopover,
		saveDraftPopover: persistence.saveDraftPopover,
		cancelDraftPopover: persistence.cancelDraftPopover,
		deleteDraftPopover: persistence.deleteDraftPopover
	};
}
