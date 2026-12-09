import { isDraftPopoverKeptOnDismiss } from './calendar-draft-popover-state';
import type { DraftPopoverState } from './calendar-draft-popover-state';

export type CalendarDraftPopoverDismissOptions = {
	stageElement: HTMLElement;
	getDraftPopover: () => DraftPopoverState | null;
	saveDraftPopover: () => Promise<void>;
	cancelDraftPopover: () => Promise<void>;
	clearSelectedEvent: () => void;
};

export function installCalendarDraftPopoverDismiss(options: CalendarDraftPopoverDismissOptions): () => void {
	let shouldSuppressNextClick = false;

	const dismissPopover = (popover: DraftPopoverState): void => {
		const dismissAction = isDraftPopoverKeptOnDismiss(popover) ? options.saveDraftPopover : options.cancelDraftPopover;
		void dismissAction();
	};

	const handlePointerDown = (event: PointerEvent): void => {
		const popover = options.getDraftPopover();
		if (!popover || !(event.target instanceof Element)) return;
		if (isDraftPopoverElement(event.target)) return;
		const isInsideCalendarStage = options.stageElement.contains(event.target);
		const isCalendarEvent = Boolean(event.target.closest('[data-calendar-event-id]'));
		dismissPopover(popover);
		if (!isCalendarEvent) options.clearSelectedEvent();
		if (!isInsideCalendarStage || isCalendarEvent) return;
		shouldSuppressNextClick = true;
		event.preventDefault();
		event.stopPropagation();
		event.stopImmediatePropagation();
	};

	const handleClick = (event: MouseEvent): void => {
		if (!shouldSuppressNextClick) return;
		shouldSuppressNextClick = false;
		if (event.target instanceof Element && isDraftPopoverElement(event.target)) return;
		event.preventDefault();
		event.stopPropagation();
		event.stopImmediatePropagation();
	};

	const handleScroll = (event: Event): void => {
		const popover = options.getDraftPopover();
		if (!popover) return;
		if (isDraftPopoverTarget(event.target)) return;
		dismissPopover(popover);
	};

	const handleWheel = (event: WheelEvent): void => {
		const popover = options.getDraftPopover();
		if (!popover) return;
		if (isDraftPopoverTarget(event.target)) return;
		dismissPopover(popover);
	};

	document.addEventListener('pointerdown', handlePointerDown, true);
	document.addEventListener('click', handleClick, true);
	document.addEventListener('scroll', handleScroll, true);
	document.addEventListener('wheel', handleWheel, true);

	return () => {
		document.removeEventListener('pointerdown', handlePointerDown, true);
		document.removeEventListener('click', handleClick, true);
		document.removeEventListener('scroll', handleScroll, true);
		document.removeEventListener('wheel', handleWheel, true);
	};
}

function isDraftPopoverElement(element: Element): boolean {
	return Boolean(
		element.closest('[data-slot="popover-content"], [data-slot="sheet-content"], [data-slot="sheet-overlay"], [data-slot="select-content"]')
	);
}

function isDraftPopoverTarget(target: EventTarget | null): boolean {
	if (target instanceof Element) return isDraftPopoverElement(target);
	if (target instanceof Text) return Boolean(target.parentElement && isDraftPopoverElement(target.parentElement));
	return false;
}
