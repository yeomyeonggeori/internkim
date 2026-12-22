import { describe, expect, test } from 'bun:test';
import { moreItemAbove, moreNavigationDirection } from '$lib/components/more-navigation';

const items = ['/example-co/mail/', '/example-co/settings/'];

describe('the way back from a page under More', () => {
	test('leads to the item a deeper page belongs to, and from the item itself to More', () => {
		expect(moreItemAbove('/example-co/settings/profile', items)).toBe('/example-co/settings/');
		expect(moreItemAbove('/example-co/settings/', items)).toBeUndefined();
		expect(moreItemAbove('/example-co/mail', items)).toBeUndefined();
	});

	test('slides forward one level down and back one level up', () => {
		expect(moreNavigationDirection('/example-co/more/', '/example-co/settings/', items)).toBe('forward');
		expect(moreNavigationDirection('/example-co/settings/', '/example-co/settings/profile', items)).toBe('forward');
		expect(moreNavigationDirection('/example-co/settings/profile', '/example-co/settings', items)).toBe('back');
		expect(moreNavigationDirection('/example-co/settings/', '/example-co/more', items)).toBe('back');
		expect(moreNavigationDirection('/example-co/settings/profile', '/example-co/more', items)).toBe('back');
	});

	test('does not slide between pages that are not one above the other', () => {
		expect(moreNavigationDirection('/example-co/mail', '/example-co/settings', items)).toBeUndefined();
		expect(moreNavigationDirection('/example-co/task', '/example-co/mail', items)).toBeUndefined();
	});
});
