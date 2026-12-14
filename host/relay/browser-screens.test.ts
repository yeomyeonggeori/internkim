import { afterAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BrowserScreens, NoBrowserToShow, type AskAboutBrowser } from './browser-screens';
import { LocalScreens, localScreensPath } from './local-screens';
import { shownStepMethod } from './watched-screens';

const gatewayWatchers: string[] = [];

const gateway = Bun.serve({
	hostname: '127.0.0.1',
	port: 0,
	fetch(request, server) {
		gatewayWatchers.push(`${new URL(request.url).pathname} ${request.headers.get('Authorization')}`);
		return server.upgrade(request) ? undefined : new Response('no socket', { status: 400 });
	},
	websocket: {
		message: (socket, message) => void socket.send(JSON.stringify({ id: JSON.parse(String(message)).id, result: { shownBy: 'the requester' } }))
	}
});

const localScreens = new LocalScreens(unusedPort());
const relay = Bun.serve({
	hostname: '127.0.0.1',
	port: Number(new URL(localScreens.watch('unused').screenURL).port),
	fetch: (request, server) => localScreens.upgrade(request, server),
	websocket: localScreens.websocket
});

function unusedPort(): number {
	const probe = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
	const { port = 0 } = probe;
	probe.stop(true);
	return port;
}

afterAll(() => {
	gateway.stop(true);
	relay.stop(true);
});

function screensAsking(ask: AskAboutBrowser): BrowserScreens {
	return new BrowserScreens({ gatewayURL: `ws://127.0.0.1:${gateway.port}/`, companyID: 'company-1', hostAccessToken: async () => 'host-session', local: localScreens, ask });
}

function browserShownAt(address: unknown): void {
	const shown = new WebSocket(String(address));
	shown.addEventListener('message', (message) => shown.send(JSON.stringify({ id: JSON.parse(String(message.data)).id, result: { shownBy: 'the company' } })));
}

describe('a browser shown to its requester', () => {
	test("on the requester's computer is watched through the gateway", async () => {
		const asked: unknown[] = [];
		const screens = screensAsking(async (...question) => {
			asked.push(question);
			return { status: 200, body: {} };
		});

		const page = await screens.open('requester', 'sample@example.com');

		const screenID = gatewayWatchers[0]?.match(/screen-watch\/(\S+) Bearer host-session$/)?.[1];
		expect(asked).toEqual([['show', 'sample@example.com', { place: 'requester', screenURL: `ws://127.0.0.1:${gateway.port}/company/company-1/screen/${screenID}` }]]);
		expect(await page.send('Page.enable')).toEqual({ shownBy: 'the requester' });
		page.close();
	});

	test('on this computer is watched without leaving it, at an address that takes one screen once', async () => {
		let address: unknown;
		const screens = screensAsking(async (_question, _email, asked) => {
			address = asked?.screenURL;
			browserShownAt(address);
			return { status: 200, body: {} };
		});

		const page = await screens.open('company', 'sample@example.com');

		expect(await page.send('Page.enable')).toEqual({ shownBy: 'the company' });
		expect((await fetch(String(address).replace('ws:', 'http:'))).status).toBe(404);
		expect((await fetch(`http://127.0.0.1:${relay.port}${localScreensPath}guessed`)).status).toBe(404);
		page.close();
	});

	test('that is not shown is an error saying why', async () => {
		const refusing = (status: number, error: string) => screensAsking(async () => ({ status, body: { error } }));

		for (const place of ['company', 'requester'] as const) {
			await expect(refusing(404, 'no browser is open').open(place, 'sample@example.com')).rejects.toThrow(NoBrowserToShow);
			await expect(refusing(502, 'the page could not be reached').open(place, 'sample@example.com')).rejects.toThrow('the page could not be reached');
		}
	});
});

test('the words this relay and the browser station use for a screen are the same', () => {
	const goSource = (path: string) => readFileSync(join(import.meta.dir, '../../internal', path), 'utf8');
	const locations = goSource('capabilityd/browser_locations.go');
	const routes = goSource('capabilityd/service.go');

	expect(goSource('browserstation/shown_step.go')).toContain(`= "${shownStepMethod}"`);
	for (const place of ['company', 'requester', 'desktop']) expect(locations).toContain(`browserPlace = "${place}"`);
	for (const question of ['look', 'show', 'take-over']) expect(routes).toContain(`browserScreenPath+"${question}"`);
});
