import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { openOnceKeyboardDismissed } from '../../src/lib/components/channel/keyboard-dismissal';

type ScheduledTimer = { identifier: number; dueAt: number; callback: () => void };

class FakeClock {
	now = 0;
	scheduled: ScheduledTimer[] = [];
	scheduledCount = 0;
	private nextIdentifier = 1;

	setTimeout = (callback: () => void, delay: number): number => {
		const identifier = this.nextIdentifier++;
		this.scheduled.push({ identifier, dueAt: this.now + delay, callback });
		this.scheduledCount++;
		return identifier;
	};

	clearTimeout = (identifier: number): void => {
		this.scheduled = this.scheduled.filter((timer) => timer.identifier !== identifier);
	};

	advanceTo(time: number): void {
		for (let timer = this.nextDueBy(time); timer; timer = this.nextDueBy(time)) {
			this.scheduled = this.scheduled.filter((scheduled) => scheduled !== timer);
			this.now = timer.dueAt;
			timer.callback();
		}
		this.now = time;
	}

	private nextDueBy(time: number): ScheduledTimer | undefined {
		const due = this.scheduled.filter((timer) => timer.dueAt <= time);
		due.sort((first, second) => first.dueAt - second.dueAt || first.identifier - second.identifier);
		return due[0];
	}
}

class FakeHTMLElement {
	blurCount = 0;
	constructor(private readonly isTypingElement: boolean) {}
	matches(): boolean {
		return this.isTypingElement;
	}
	blur(): void {
		this.blurCount++;
	}
}

class FakeRoot {
	attributes = new Set<string>();
	hasAttribute(name: string): boolean {
		return this.attributes.has(name);
	}
}

const originalGlobals = {
	window: globalThis.window,
	document: globalThis.document,
	HTMLElement: globalThis.HTMLElement,
	setTimeout: globalThis.setTimeout,
	clearTimeout: globalThis.clearTimeout
};

let clock: FakeClock;

beforeEach(() => {
	clock = new FakeClock();
	Object.assign(globalThis, { HTMLElement: FakeHTMLElement, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
});

afterEach(() => {
	Object.assign(globalThis, originalGlobals);
});

function installPhone(options: { activeElement: FakeHTMLElement | null; isKeyboardOpen: boolean }): { viewport: { height: number; offsetTop: number }; openCount: () => number; open: () => void } {
	const viewport = { height: 500, offsetTop: 0 };
	const root = new FakeRoot();
	if (options.isKeyboardOpen) root.attributes.add('data-mobile-keyboard-open');
	Object.assign(globalThis, { window: { visualViewport: viewport }, document: { documentElement: root, activeElement: options.activeElement } });
	let opened = 0;
	return { viewport, openCount: () => opened, open: () => opened++ };
}

describe('openOnceKeyboardDismissed', () => {
	test('waits for a keyboard that closes late until the viewport has grown and settled', () => {
		const phone = installPhone({ activeElement: new FakeHTMLElement(true), isKeyboardOpen: true });
		openOnceKeyboardDismissed(phone.open);
		clock.advanceTo(390);
		expect(phone.openCount()).toBe(0);
		phone.viewport.height = 700;
		clock.advanceTo(440);
		phone.viewport.height = 844;
		clock.advanceTo(490);
		expect(phone.openCount()).toBe(0);
		clock.advanceTo(500);
		expect(phone.openCount()).toBe(1);
	});

	test('does not open while the viewport is still changing between checks', () => {
		const phone = installPhone({ activeElement: new FakeHTMLElement(true), isKeyboardOpen: true });
		openOnceKeyboardDismissed(phone.open);
		for (let time = 40; time < 1000; time += 50) {
			phone.viewport.height += 20;
			clock.advanceTo(time);
			expect(phone.openCount()).toBe(0);
		}
		clock.advanceTo(1000);
		expect(phone.openCount()).toBe(1);
	});

	test('opens once only and leaves no check behind', () => {
		const phone = installPhone({ activeElement: new FakeHTMLElement(true), isKeyboardOpen: true });
		openOnceKeyboardDismissed(phone.open);
		const scheduledBeforeReturning = clock.scheduledCount;
		phone.viewport.height = 844;
		clock.advanceTo(100);
		expect(phone.openCount()).toBe(1);
		clock.advanceTo(2000);
		expect(phone.openCount()).toBe(1);
		expect(clock.scheduled).toEqual([]);
		expect(clock.scheduledCount).toBe(scheduledBeforeReturning);
	});

	test('opens at the limit when the keyboard never reports closing', () => {
		const phone = installPhone({ activeElement: new FakeHTMLElement(true), isKeyboardOpen: true });
		openOnceKeyboardDismissed(phone.open);
		clock.advanceTo(999);
		expect(phone.openCount()).toBe(0);
		clock.advanceTo(1000);
		expect(phone.openCount()).toBe(1);
		clock.advanceTo(2000);
		expect(phone.openCount()).toBe(1);
	});

	test('opens at once when a field is focused but no keyboard is open', () => {
		const field = new FakeHTMLElement(true);
		const phone = installPhone({ activeElement: field, isKeyboardOpen: false });
		openOnceKeyboardDismissed(phone.open);
		expect(field.blurCount).toBe(1);
		expect(phone.openCount()).toBe(1);
		expect(clock.scheduledCount).toBe(0);
	});

	test('waits when the tap already took focus from the field but the keyboard is still open', () => {
		const phone = installPhone({ activeElement: new FakeHTMLElement(false), isKeyboardOpen: true });
		openOnceKeyboardDismissed(phone.open);
		clock.advanceTo(240);
		expect(phone.openCount()).toBe(0);
		phone.viewport.height = 844;
		clock.advanceTo(300);
		expect(phone.openCount()).toBe(1);
	});

	test('opens at once when nothing typing is focused and no keyboard is open', () => {
		const phone = installPhone({ activeElement: new FakeHTMLElement(false), isKeyboardOpen: false });
		openOnceKeyboardDismissed(phone.open);
		expect(phone.openCount()).toBe(1);
		expect(clock.scheduledCount).toBe(0);
	});
});
