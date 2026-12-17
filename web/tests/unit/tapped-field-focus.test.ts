import { afterEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { focusTappedFieldsWithoutScrollingPage } from '../../src/lib/tapped-field-focus';

const originalGlobals = { window: globalThis.window, document: globalThis.document, Element: globalThis.Element };

type FocusCall = { preventScroll?: boolean };

function installPhone(hasGestureEvents = true) {
	const window = new Window({ url: 'https://example.com' });
	if (hasGestureEvents) Object.assign(window, { GestureEvent: class {} });
	Object.assign(window, { matchMedia: () => ({ matches: true }) });
	window.document.body.innerHTML = '<div contenteditable="true">안녕</div><input type="checkbox"><p>메시지</p><div data-slot="input-group"><span class="edge"></span><div contenteditable="true" class="grouped"></div><button>보내기</button></div>';
	Object.assign(window.document, { caretRangeFromPoint: () => null });
	Object.assign(globalThis, { window, document: window.document, Element: window.Element });
	const stop = focusTappedFieldsWithoutScrollingPage();
	return { document: window.document, window, stop };
}

function touch(target: unknown, type: 'touchstart' | 'touchend', x: number, y: number, time: number) {
	const event = new (globalThis.window as unknown as Window).Event(type, { bubbles: true, cancelable: true });
	const point = { clientX: x, clientY: y };
	Object.defineProperty(event, 'touches', { value: type === 'touchstart' ? [point] : [] });
	Object.defineProperty(event, 'changedTouches', { value: [point] });
	Object.defineProperty(event, 'timeStamp', { value: time });
	(target as { dispatchEvent(event: unknown): boolean }).dispatchEvent(event);
	return event;
}

function recordFocus(element: { focus: (options?: FocusCall) => void }): FocusCall[] {
	const calls: FocusCall[] = [];
	element.focus = (options?: FocusCall) => calls.push(options ?? {});
	return calls;
}

afterEach(() => {
	Object.assign(globalThis, originalGlobals);
});

describe('focusTappedFieldsWithoutScrollingPage', () => {
	test('focuses a tapped field itself so WebKit has no page to scroll', () => {
		const { document, stop } = installPhone();
		const field = document.querySelector('[contenteditable]')!;
		const focusCalls = recordFocus(field as never);
		touch(field, 'touchstart', 10, 10, 0);
		const end = touch(field, 'touchend', 12, 11, 120);
		expect(end.defaultPrevented).toBe(true);
		expect(focusCalls).toEqual([{ preventScroll: true }]);
		stop();
	});

	test('leaves a drag that ends on a field to the browser', () => {
		const { document, stop } = installPhone();
		const field = document.querySelector('[contenteditable]')!;
		const focusCalls = recordFocus(field as never);
		touch(field, 'touchstart', 10, 10, 0);
		const end = touch(field, 'touchend', 10, 80, 120);
		expect(end.defaultPrevented).toBe(false);
		expect(focusCalls).toEqual([]);
		stop();
	});

	test('leaves a checkbox to the browser', () => {
		const { document, stop } = installPhone();
		const checkbox = document.querySelector('input')!;
		touch(checkbox, 'touchstart', 10, 10, 0);
		expect(touch(checkbox, 'touchend', 10, 10, 80).defaultPrevented).toBe(false);
		stop();
	});

	test('leaves a tap inside a field that already has focus to the browser', () => {
		const { document, stop } = installPhone();
		const field = document.querySelector('[contenteditable]') as unknown as HTMLElement;
		field.focus();
		touch(field, 'touchstart', 10, 10, 0);
		expect(touch(field, 'touchend', 10, 10, 80).defaultPrevented).toBe(false);
		stop();
	});

	test('does nothing where the browser has no iOS keyboard', () => {
		const { document, stop } = installPhone(false);
		const field = document.querySelector('[contenteditable]')!;
		touch(field, 'touchstart', 10, 10, 0);
		expect(touch(field, 'touchend', 10, 10, 80).defaultPrevented).toBe(false);
		stop();
	});

	test('treats a tap on the padding around a field as a tap on that field', () => {
		const { document, stop } = installPhone();
		const field = document.querySelector('.grouped')!;
		const focusCalls = recordFocus(field as never);
		const edge = document.querySelector('.edge')!;
		touch(edge, 'touchstart', 10, 10, 0);
		expect(touch(edge, 'touchend', 10, 10, 80).defaultPrevented).toBe(true);
		expect(focusCalls).toEqual([{ preventScroll: true }]);
		stop();
	});

	test('leaves a button beside a field to the browser', () => {
		const { document, stop } = installPhone();
		const button = document.querySelector('button')!;
		touch(button, 'touchstart', 10, 10, 0);
		expect(touch(button, 'touchend', 10, 10, 80).defaultPrevented).toBe(false);
		stop();
	});
});
