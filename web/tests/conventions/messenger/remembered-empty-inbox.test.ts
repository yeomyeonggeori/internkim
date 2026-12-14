import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { rememberVerifiedScope } from '$lib/messenger/cache-scope';
import { keepCachedInbox, remembersEmptyInbox } from '$lib/messenger/inbox-cache';

const className = 'internkim-inbox-empty';
const scope = { key: JSON.stringify(['https://sample.example.com', 'sample-account', 'sample-company']), generation: 0 };
const entry = {
	id: 'message-1',
	conversationID: 'channel-1',
	reason: 'mention' as const,
	isUnread: true,
	sender: { id: 'sample-person', name: '이샘플' },
	text: '확인 부탁드려요',
	attachmentKinds: [],
	sentAt: '2026-10-06T02:00:00Z'
};
const page = readFileSync('src/app.html', 'utf8');
const styles = readFileSync('src/app.css', 'utf8');
const heldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function memoryStorage() {
	const held = new Map<string, string>();
	return {
		getItem: (key: string) => held.get(key) ?? null,
		setItem: (key: string, value: string) => void held.set(key, value)
	};
}

function pageScriptSaysEmpty(): boolean {
	const script = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]).find((source) => source.includes(className));
	if (!script) throw new Error('app.html no longer decides whether the remembered inbox is empty');
	const classes = new Set<string>();
	const classList = {
		toggle: (name: string, isOn: boolean) => (isOn ? classes.add(name) : classes.delete(name)),
		remove: (name: string) => classes.delete(name)
	};
	new Function('localStorage', 'document', script)(globalThis.localStorage, { documentElement: { classList } });
	return classes.has(className);
}

describe('the first page and the messenger agree on a remembered empty inbox', () => {
	beforeEach(() => {
		Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage(), configurable: true });
	});

	afterEach(() => {
		if (heldStorage) Object.defineProperty(globalThis, 'localStorage', heldStorage);
		else Reflect.deleteProperty(globalThis, 'localStorage');
	});

	test('a device that remembers nothing draws the inbox', () => {
		expect([pageScriptSaysEmpty(), remembersEmptyInbox()]).toEqual([false, false]);
	});

	test('an inbox remembered as empty opens the conversation', () => {
		rememberVerifiedScope(scope.key);
		keepCachedInbox(scope, []);
		expect([pageScriptSaysEmpty(), remembersEmptyInbox()]).toEqual([true, true]);
	});

	test('an inbox remembered with entries draws the inbox', () => {
		rememberVerifiedScope(scope.key);
		keepCachedInbox(scope, [entry]);
		expect([pageScriptSaysEmpty(), remembersEmptyInbox()]).toEqual([false, false]);
	});

	test('the stylesheet listens to the same class, and only until the page is hydrated', () => {
		expect(styles).toContain(`html.${className}:not([data-hydrated]) &`);
	});
});
