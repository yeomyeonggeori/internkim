import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';

import { forgetKeptPictures, readKeptAgent, readKeptPeople, writeKeptAgent, writeKeptPeople } from '$lib/stores/person-picture-cache';

function createMemoryStorage(): Storage {
	const entries = new Map<string, string>();
	return {
		get length() {
			return entries.size;
		},
		clear: () => entries.clear(),
		getItem: (key: string) => entries.get(key) ?? null,
		key: (index: number) => [...entries.keys()][index] ?? null,
		removeItem: (key: string) => {
			entries.delete(key);
		},
		setItem: (key: string, value: string) => {
			entries.set(key, value);
		}
	};
}

const scope = 'company-1';

const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');

beforeAll(() => {
	Object.defineProperty(globalThis, 'window', {
		value: { localStorage: createMemoryStorage() },
		configurable: true,
		writable: true
	});
});

afterAll(() => {
	if (originalWindowDescriptor) {
		Object.defineProperty(globalThis, 'window', originalWindowDescriptor);
		return;
	}
	delete (globalThis as { window?: Window }).window;
});

describe('what is kept to draw people before the record answers', () => {
	beforeEach(() => {
		window.localStorage.clear();
		writeKeptPeople(
			{
				memberOfEmail: new Map([['sample@example.com', 'member-1']]),
				memberOfExternal: new Map([['account-1', 'member-1']]),
				pictureOfMember: new Map([['member-1', 'company-1/file/one']])
			},
			scope
		);
		writeKeptAgent('agent-account', scope);
	});

	test('is read back on a later visit', () => {
		const people = readKeptPeople(scope);

		expect(people?.memberOfEmail.get('sample@example.com')).toBe('member-1');
		expect(people?.memberOfExternal.get('account-1')).toBe('member-1');
		expect(people?.pictureOfMember.get('member-1')).toBe('company-1/file/one');
		expect(readKeptAgent(scope)).toBe('agent-account');
	});

	test('belongs to one company', () => {
		expect(readKeptPeople('company-2')).toBeNull();
		expect(readKeptAgent('company-2')).toBe('');
	});

	test('is gone after being forgotten', () => {
		forgetKeptPictures();

		expect(readKeptPeople(scope)).toBeNull();
		expect(readKeptAgent(scope)).toBe('');
	});
});