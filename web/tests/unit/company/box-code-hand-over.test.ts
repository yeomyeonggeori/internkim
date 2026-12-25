import { describe, expect, test } from 'bun:test';
import { codeInHash, codePageAddress, isAwaitedCode, waitForCodeOf } from '../../../src/routes/settings/setup/box-code-hand-over';

const publicKey = 'oYwaGe-VYDGlZRd4ButkPDL65UP6m3BBNTUfLugolZI';
const anotherKey = 'A'.repeat(43);
const box = {
	publicKey,
	announcedAt: '2026-12-24T00:00:00.000Z',
	hostName: 'kimmini',
	pairingPageAddresses: ['http://kimmini.local:18088/', 'http://192.168.0.7:18088/']
};

function emptyStorage() {
	const kept = new Map<string, string>();
	return {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value)
	};
}

describe('the page a box shows its code on', () => {
	test('is told where to hand the code back', () => {
		expect(codePageAddress(box, 'app', 'acme')).toBe('http://192.168.0.7:18088/?to=app');
		expect(codePageAddress(box, 'browser', 'acme')).toBe('http://192.168.0.7:18088/?to=web&company=acme');
	});

	test('only shows the code when nothing can take it back', () => {
		expect(codePageAddress(box, 'nowhere', 'acme')).toBe('http://192.168.0.7:18088/');
		expect(codePageAddress(box, 'browser', '')).toBe('http://192.168.0.7:18088/');
		expect(codePageAddress({ ...box, pairingPageAddresses: [] }, 'app', 'acme')).toBeNull();
	});
});

describe('a code handed back', () => {
	const handed = { publicKey, code: 'ABCD-EFGH' };

	test('is read from the address', () => {
		expect(codeInHash(`#box=${publicKey}&code=ABCD-EFGH`)).toEqual(handed);
		expect(codeInHash('#elsewhere')).toBeNull();
	});

	test('can be sent again, for the box this person asked about', () => {
		const storage = emptyStorage();
		waitForCodeOf(publicKey, 'acme', storage, 0);
		expect(isAwaitedCode(handed, 'acme', storage, 1000)).toBe(true);
		expect(isAwaitedCode(handed, 'acme', storage, 1000)).toBe(true);
	});

	test('is refused when nobody asked, for another box or company, or long after', () => {
		expect(isAwaitedCode(handed, 'acme', emptyStorage(), 0)).toBe(false);
		const storage = emptyStorage();
		waitForCodeOf(anotherKey, 'acme', storage, 0);
		expect(isAwaitedCode(handed, 'acme', storage, 1000)).toBe(false);
		waitForCodeOf(publicKey, 'acme', storage, 0);
		expect(isAwaitedCode(handed, 'another', storage, 1000)).toBe(false);
		expect(isAwaitedCode(handed, 'acme', storage, 16 * 60_000)).toBe(false);
	});
});
