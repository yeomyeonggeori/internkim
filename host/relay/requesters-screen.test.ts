import { afterAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { browserStationCapability, openRequestersScreen, showScreenKind } from './requesters-screen';

type Posted = { desktopOwner?: string; needs?: string; work?: Record<string, unknown> };

const watchers: string[] = [];
const posted: Posted[] = [];
let desktopAnswer: unknown = { status: 200, body: { page: { url: 'https://portal.example.com/login' } } };

const gateway = Bun.serve({
	hostname: '127.0.0.1',
	port: 0,
	async fetch(request, server) {
		const path = new URL(request.url).pathname;
		if (path.includes('/screen-watch/')) {
			watchers.push(`${path} ${request.headers.get('Authorization')}`);
			return server.upgrade(request) ? undefined : new Response('no socket', { status: 400 });
		}
		posted.push(await request.json());
		return Response.json(desktopAnswer);
	},
	websocket: {
		message: (socket, message) => void socket.send(JSON.stringify({ id: JSON.parse(String(message)).id, result: { shownBy: 'the requester' } }))
	}
});
afterAll(() => gateway.stop(true));

const route = { gatewayURL: `ws://127.0.0.1:${gateway.port}/`, companyID: 'company-1', hostAccessToken: async () => 'host-session' };

describe("the browser on the requester's computer", () => {
	test('is shown at the address this relay is already watching, and answers as a page', async () => {
		const page = await openRequestersScreen(route, 'sample@example.com');

		const [watcher] = watchers;
		const screenID = watcher?.match(/screen-watch\/(\S+) Bearer host-session$/)?.[1];
		expect(posted[0]).toMatchObject({
			desktopOwner: 'sample@example.com',
			needs: 'browser-station',
			work: { requester: 'sample@example.com', kind: 'show_screen', screenURL: `ws://127.0.0.1:${gateway.port}/company/company-1/screen/${screenID}` }
		});
		expect(await page.send('Page.enable')).toEqual({ shownBy: 'the requester' });
		page.close();
	});

	test('that is not shown is an error saying why', async () => {
		for (const [answer, reason] of [
			[{ status: 503, body: { error: 'this person has no desktop connected' } }, 'this person has no desktop connected'],
			[{ status: 200, body: { refusal: 'commands is empty' } }, 'commands is empty']
		] as const) {
			desktopAnswer = answer;
			await expect(openRequestersScreen(route, 'sample@example.com')).rejects.toThrow(reason);
		}
	});
});

test('the words this relay and capabilityd use for a screen are the same', () => {
	const goSource = (path: string) => readFileSync(join(import.meta.dir, '../../internal', path), 'utf8');
	const locations = goSource('capabilityd/browser_locations.go');

	expect(goSource('browserstation/request.go')).toContain(`= "${showScreenKind}"`);
	expect(goSource('capabilityd/requester_browser_stations.go')).toContain(`const browserStationCapability = "${browserStationCapability}"`);
	for (const place of ['company', 'requester', 'desktop']) expect(locations).toContain(`browserPlace = "${place}"`);
});
