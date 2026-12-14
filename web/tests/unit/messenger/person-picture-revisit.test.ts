import { beforeAll, describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

type Revisit = {
	askedWith: string[];
	unchanged: string;
	changed: string;
	expired: string;
	removed: string;
	isReusedAddressGivenMoreTime: boolean;
};

let revisit: Revisit;

beforeAll(async () => {
	const output = await runInItsOwnProcess(new URL('./person-picture-revisit.fixture.ts', import.meta.url), 'script');
	revisit = JSON.parse(output);
}, ownProcessTimeoutMilliseconds);

describe('a picture kept on an earlier visit', () => {
	test('is drawn without asking again while the messenger names the same avatar and its address is still signed', () => {
		expect(revisit.unchanged).toBe('signed-earlier');
	});

	test('is asked after again once its signature runs out, or once the messenger names a different avatar', () => {
		expect(revisit.askedWith.toSorted()).toEqual([
			'https://relay.example.com/media/kept.png',
			'https://relay.example.com/media/new.png',
			'https://relay.example.com/media/removed.png'
		]);
		expect(revisit.expired).toBe('https://relay.example.com/media/kept.png?signed=now');
		expect(revisit.changed).toBe('https://relay.example.com/media/new.png?signed=now');
	});

	test('is asked after again when the address was kept by a release whose copies have been removed', () => {
		expect(revisit.removed).toBe('https://relay.example.com/media/removed.png?signed=now');
	});

	test('is not given more time by being drawn again', () => {
		expect(revisit.isReusedAddressGivenMoreTime).toBe(false);
	});
});
