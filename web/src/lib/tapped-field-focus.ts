const KEYBOARD_FIELDS = [
	'textarea',
	'[contenteditable]:not([contenteditable="false"])',
	'input:not([type])',
	'input[type="text"]',
	'input[type="search"]',
	'input[type="email"]',
	'input[type="url"]',
	'input[type="tel"]',
	'input[type="password"]',
	'input[type="number"]'
].join(', ');
const FIELD_GROUP = '[data-slot="input-group"]';
const GROUP_CONTROLS = 'button, a, label, select, [role="button"]';
const TAP_MAX_DISTANCE = 10;
const TAP_MAX_DURATION_MS = 500;

type TapStart = { x: number; y: number; time: number };

function fieldOfGroup(target: Element): HTMLElement | null {
	if (target.closest(GROUP_CONTROLS)) return null;
	return target.closest(FIELD_GROUP)?.querySelector<HTMLElement>(KEYBOARD_FIELDS) ?? null;
}

function keyboardFieldOf(target: EventTarget | null): HTMLElement | null {
	if (!(target instanceof Element)) return null;
	const field = target.closest<HTMLElement>(KEYBOARD_FIELDS) ?? fieldOfGroup(target);
	if (!field || field.matches(':disabled, [readonly]')) return null;
	return field;
}

function isTap(start: TapStart | undefined, end: Touch, time: number): boolean {
	if (!start) return false;
	const distance = Math.hypot(end.clientX - start.x, end.clientY - start.y);
	return distance <= TAP_MAX_DISTANCE && time - start.time <= TAP_MAX_DURATION_MS;
}

function placeCaretAt(field: HTMLElement, touch: Touch): void {
	if (!field.isContentEditable) return;
	const caret = document.caretRangeFromPoint(touch.clientX, touch.clientY);
	if (!caret || !field.contains(caret.startContainer)) return;
	window.getSelection()?.setBaseAndExtent(caret.startContainer, caret.startOffset, caret.startContainer, caret.startOffset);
}

function hasIOSKeyboard(): boolean {
	return 'GestureEvent' in window && window.matchMedia('(pointer: coarse)').matches;
}

export function focusTappedFieldsWithoutScrollingPage(): () => void {
	if (!hasIOSKeyboard()) return () => {};
	let tapStart: TapStart | undefined;

	const rememberTapStart = (event: TouchEvent) => {
		const touch = event.touches.length === 1 ? event.touches[0] : undefined;
		tapStart = touch && { x: touch.clientX, y: touch.clientY, time: event.timeStamp };
	};

	const focusTappedField = (event: TouchEvent) => {
		const touch = event.changedTouches[0];
		const field = keyboardFieldOf(event.target);
		if (!field || field === document.activeElement || !isTap(tapStart, touch, event.timeStamp)) return;
		event.preventDefault();
		field.focus({ preventScroll: true });
		placeCaretAt(field, touch);
	};

	document.addEventListener('touchstart', rememberTapStart, { capture: true, passive: true });
	document.addEventListener('touchend', focusTappedField, { capture: true, passive: false });
	return () => {
		document.removeEventListener('touchstart', rememberTapStart, { capture: true });
		document.removeEventListener('touchend', focusTappedField, { capture: true });
	};
}
