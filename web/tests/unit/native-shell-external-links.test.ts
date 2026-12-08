import { describe, expect, test } from 'bun:test';
import { leavesTheApp, openPageOutsideTheAppInNewTab } from '$lib/native-shell/external-links';

const appOrigin = 'https://intern.kim';

describe('leavesTheApp', () => {
	test('keeps a link to the app itself inside the app', () => {
		expect(leavesTheApp({ protocol: 'https:', origin: appOrigin }, appOrigin)).toBe(false);
	});

	test('sends a link to another site to the browser', () => {
		expect(leavesTheApp({ protocol: 'https:', origin: 'https://map.example.com' }, appOrigin)).toBe(true);
		expect(leavesTheApp({ protocol: 'http:', origin: 'http://example.com' }, appOrigin)).toBe(true);
	});

	test('hands mail and phone links to their own apps', () => {
		expect(leavesTheApp({ protocol: 'mailto:', origin: 'null' }, appOrigin)).toBe(true);
		expect(leavesTheApp({ protocol: 'tel:', origin: 'null' }, appOrigin)).toBe(true);
	});

	test('leaves blob and data links to the page', () => {
		expect(leavesTheApp({ protocol: 'blob:', origin: appOrigin }, appOrigin)).toBe(false);
		expect(leavesTheApp({ protocol: 'data:', origin: 'null' }, appOrigin)).toBe(false);
	});
});

type FakeTab = {
	opener: unknown;
	sentTo: string | null;
	isClosed: boolean;
	location: { replace(url: string): void };
	close(): void;
};

function fakeTab(): FakeTab {
	const tab: FakeTab = {
		opener: 'the app',
		sentTo: null,
		isClosed: false,
		location: {
			replace(url: string) {
				tab.sentTo = url;
			}
		},
		close() {
			tab.isClosed = true;
		}
	};
	return tab;
}

const checkoutURL = 'https://checkout.example.com/session';

describe('openPageOutsideTheAppInNewTab', () => {
	test('opens the tab before the address arrives, cuts its opener, and sends it there', async () => {
		const tab = fakeTab();
		const { promise, resolve } = Promise.withResolvers<string>();
		const opening = openPageOutsideTheAppInNewTab(promise, () => tab);
		expect(tab.opener).toBeNull();
		expect(tab.sentTo).toBeNull();
		resolve(checkoutURL);
		expect(await opening).toBe('opened-in-new-tab');
		expect(tab.sentTo).toBe(checkoutURL);
		expect(tab.isClosed).toBe(false);
	});

	test('closes the tab and passes on the failure when the address cannot be had', async () => {
		const tab = fakeTab();
		const failure = new Error('checkout unavailable');
		await expect(openPageOutsideTheAppInNewTab(Promise.reject(failure), () => tab)).rejects.toBe(failure);
		expect(tab.isClosed).toBe(true);
		expect(tab.sentTo).toBeNull();
	});

	test('reports a blocked tab', async () => {
		expect(await openPageOutsideTheAppInNewTab(Promise.resolve(checkoutURL), () => null)).toBe('blocked');
	});
});
