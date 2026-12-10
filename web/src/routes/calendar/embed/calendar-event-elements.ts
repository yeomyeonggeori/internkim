import { dayTaskEventSelectorForID } from './calendar-dayflow-dom-adapter';

export function focusCalendarEventElement(stageElement: HTMLElement | null, eventID: string): void {
	const eventElements = calendarEventElementsByID(stageElement, eventID)
		.filter(isVisibleCalendarEventElement)
		.filter((element) => !element.hasAttribute('data-calendar-event-id'));
	if (eventElements.length === 0) {
		clearFocusedCalendarEventElements(stageElement);
		return;
	}
	const focusedElements = eventElements;
	const focusedElementSet = new Set(focusedElements);
	for (const element of stageElement?.querySelectorAll<HTMLElement>('.internkim-calendar-event-focused') ?? []) {
		if (focusedElementSet.has(element)) continue;
		element.classList.remove('internkim-calendar-event-focused');
		syncCalendarEventPressedState(element, false);
	}
	for (const element of focusedElements) {
		if (!element.classList.contains('internkim-calendar-event-focused')) {
			element.classList.add('internkim-calendar-event-focused');
		}
		syncCalendarEventPressedState(element, true);
	}
}

export function clearFocusedCalendarEventElements(stageElement: HTMLElement | null): void {
	if (!stageElement) return;
	for (const element of stageElement.querySelectorAll<HTMLElement>('.internkim-calendar-event-focused')) {
		element.classList.remove('internkim-calendar-event-focused');
		syncCalendarEventPressedState(element, false);
	}
}

export function calendarEventElementsByID(stageElement: HTMLElement | null, eventID: string): HTMLElement[] {
	if (!stageElement) return [];
	return Array.from(stageElement.querySelectorAll<HTMLElement>(dayTaskEventSelectorForID(eventID)));
}

export function isVisibleCalendarEventElement(element: HTMLElement): boolean {
	const rectangle = element.getBoundingClientRect();
	return (
		rectangle.width > 0 &&
		rectangle.height > 0 &&
		rectangle.right > 0 &&
		rectangle.bottom > 0 &&
		rectangle.left < window.innerWidth &&
		rectangle.top < window.innerHeight
	);
}

function syncCalendarEventPressedState(element: HTMLElement, isPressed: boolean): void {
	if (!element.hasAttribute('aria-pressed')) return;
	const value = String(isPressed);
	if (element.getAttribute('aria-pressed') !== value) element.setAttribute('aria-pressed', value);
}
