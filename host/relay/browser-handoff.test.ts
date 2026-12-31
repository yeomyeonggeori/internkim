import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	BrowserHandoffs,
	handoffEndedEventKind,
	handoffFinishCapability,
	handoffInputCapability,
	handoffWatchCapability,
	type BrowserHandoffSettings
} from './browser-handoff';
import type { EndedHandoff } from './acp-session';
import { handoffFrameEventKind } from './browser-handoff-stream';
import type { DevtoolsEvent } from './devtools-page';
import type { DevtoolsConnection } from './page-frames';

type SentCommand = { method: string; params: Record<string, unknown> };

class FakePage implements DevtoolsConnection {
	isOpen = true;
	readonly sent: SentCommand[] = [];

	async send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
		this.sent.push({ method, params });
		if (method === 'Page.captureScreenshot') return { data: 'first-frame' };
		if (method === 'Runtime.evaluate' && String(params.expression).includes('getBoundingClientRect')) return { result: { value: '[]' } };
		if (method === 'Runtime.evaluate') return { result: { value: 'https://portal.example.com/login' } };
		return {};
	}

	onEvent(_listener: (event: DevtoolsEvent) => void): void {}

	whenClosed(): void {}

	close(): void {
		this.isOpen = false;
	}

	methods(): string[] {
		return this.sent.map((command) => command.method);
	}
}

const requester = { memberID: 'member-sample', email: 'sample@example.com' };
const stranger = { memberID: 'member-other', email: 'other@example.com' };

type Delivered = { event: Record<string, unknown>; memberID: string };

function handoffsFixture(overrides: Partial<BrowserHandoffSettings> = {}) {
	const delivered: Delivered[] = [];
	const reported: string[] = [];
	const page = new FakePage();
	const settings: BrowserHandoffSettings = {
		appURL: 'https://intern.example.com/',
		filePath: join(mkdtempSync(join(tmpdir(), 'handoffs-')), 'browser-handoffs.json'),
		openPage: async () => page,
		deliver: (event, memberID) => delivered.push({ event, memberID }),
		emailOfMember: async (memberID) => [requester, stranger].find((member) => member.memberID === memberID)?.email ?? null,
		report: (line) => reported.push(line),
		...overrides
	};
	return { handoffs: new BrowserHandoffs(settings), settings, delivered, reported, page };
}

function registration(expiresInMilliseconds = 15 * 60_000) {
	return {
		handoffID: 'handoff-1',
		requesterEmail: 'Sample@example.com',
		place: 'company',
		signInOrigin: 'https://portal.example.com',
		step: 'sign in to the vendor portal',
		expiresAt: new Date(Date.now() + expiresInMilliseconds).toISOString()
	};
}

async function eventually(isTrue: () => boolean): Promise<void> {
	const deadline = Date.now() + 2_000;
	while (!isTrue() && Date.now() < deadline) await Bun.sleep(5);
}

const claimingSessionID = 'session-1';

async function openedHandoff(overrides: Partial<BrowserHandoffSettings> = {}) {
	const ended: EndedHandoff[] = [];
	const fixture = handoffsFixture({ whenEnded: (handoff) => ended.push(handoff), ...overrides });
	expect((await fixture.handoffs.register(registration())).status).toBe(201);
	expect(await fixture.handoffs.claim('handoff-1', requester.email, claimingSessionID)).toBe('open');
	return { ...fixture, ended };
}

describe('BrowserHandoffs', () => {
	test('a hand-over waits until its question claims it and is named by one link', async () => {
		const { handoffs } = handoffsFixture();

		await handoffs.register(registration());

		expect(handoffs.statusOf('handoff-1')).toEqual({ status: 200, body: { status: 'waiting', place: 'company', signInOrigin: 'https://portal.example.com' } });
		expect(handoffs.linkOf('handoff-1')).toBe('https://intern.example.com/handoff/handoff-1');
		expect(await handoffs.claim('handoff-1', requester.email, claimingSessionID)).toBe('open');
		expect(handoffs.statusOf('handoff-1').body).toEqual({ status: 'open', place: 'company', signInOrigin: 'https://portal.example.com' });
	});

	test('a question asked in someone else’s session cannot open the hand-over', async () => {
		const { handoffs } = handoffsFixture();
		await handoffs.register(registration());

		expect(await handoffs.claim('handoff-1', stranger.email, claimingSessionID)).toBe('refused');
		expect(handoffs.statusOf('handoff-1').body).toEqual({ status: 'waiting', place: 'company', signInOrigin: 'https://portal.example.com' });
	});

	test('only the requester sees or drives the handed-over browser', async () => {
		const { handoffs, delivered, page } = await openedHandoff();

		for (const capability of [handoffWatchCapability, handoffInputCapability, handoffFinishCapability]) {
			const refused = await handoffs.serve(capability, { handoffID: 'handoff-1', inputs: [{ type: 'text', text: 'x' }] }, stranger.memberID);
			expect(refused.status).toBe(403);
		}
		expect(page.sent).toEqual([]);
		expect(delivered).toEqual([]);

		const watched = await handoffs.serve(handoffWatchCapability, { handoffID: 'handoff-1', viewport: { width: 390, height: 700 } }, requester.memberID);
		expect(watched.status).toBe(200);
		await Bun.sleep(10);
		expect(page.methods()).toContain('Page.startScreencast');
		expect(delivered.every((delivery) => delivery.memberID === requester.memberID)).toBe(true);
		expect(delivered.some((delivery) => delivery.event.kind === handoffFrameEventKind)).toBe(true);
	});

	test('what the requester types goes to the page and nowhere else', async () => {
		const { handoffs, page, reported, settings } = await openedHandoff();
		const typed = 'correct-horse-battery-staple';

		const taken = await handoffs.serve(handoffInputCapability, { handoffID: 'handoff-1', inputs: [{ type: 'text', text: typed }] }, requester.memberID);
		await Bun.sleep(10);
		await handoffs.serve(handoffFinishCapability, { handoffID: 'handoff-1', outcome: 'done' }, requester.memberID);

		expect(taken).toEqual({ status: 200, body: { accepted: 1 } });
		expect(page.sent).toContainEqual({ method: 'Input.insertText', params: { text: typed } });
		expect(reported.join('\n')).not.toContain(typed);
		expect(await Bun.file(settings.filePath).text()).not.toContain(typed);
	});

	test('finishing hands the browser back once, tells the page and reports the end to the session that claimed it', async () => {
		const { handoffs, delivered, page, ended } = await openedHandoff();
		await handoffs.serve(handoffWatchCapability, { handoffID: 'handoff-1' }, requester.memberID);

		const finished = await handoffs.serve(handoffFinishCapability, { handoffID: 'handoff-1', outcome: 'done' }, requester.memberID);
		const again = await handoffs.serve(handoffFinishCapability, { handoffID: 'handoff-1', outcome: 'done' }, requester.memberID);

		expect(finished).toEqual({ status: 200, body: { status: 'done' } });
		expect(again.status).toBe(404);
		expect(ended).toEqual([{ handoffID: 'handoff-1', sessionID: claimingSessionID }]);
		expect(delivered).toContainEqual({ event: { kind: handoffEndedEventKind, handoffID: 'handoff-1', status: 'done' }, memberID: requester.memberID });
		await Bun.sleep(10);
		expect(page.methods()).toContain('Emulation.clearDeviceMetricsOverride');
		expect(page.isOpen).toBe(false);
	});

	test('stopping without finishing is told as abandoned', async () => {
		const { handoffs, ended } = await openedHandoff();

		await handoffs.serve(handoffFinishCapability, { handoffID: 'handoff-1', outcome: 'abandoned' }, requester.memberID);

		expect(handoffs.statusOf('handoff-1').body).toEqual({ status: 'abandoned', place: 'company', signInOrigin: 'https://portal.example.com' });
		expect(ended).toEqual([{ handoffID: 'handoff-1', sessionID: claimingSessionID }]);
	});

	test('a hand-over nobody finishes expires and still reports its end', async () => {
		const ended: EndedHandoff[] = [];
		const fixture = handoffsFixture({ whenEnded: (handoff) => ended.push(handoff) });
		const registering = fixture.handoffs.register(registration(30));
		const claiming = fixture.handoffs.claim('handoff-1', requester.email, claimingSessionID);
		expect(await claiming).toBe('open');
		await registering;

		await eventually(() => ended.length > 0);

		expect(fixture.handoffs.statusOf('handoff-1').body).toEqual({ status: 'expired', place: 'company', signInOrigin: 'https://portal.example.com' });
		expect(ended).toEqual([{ handoffID: 'handoff-1', sessionID: claimingSessionID }]);
	});

	test('a hand-over no question ever claims expires so the browser is not left locked', async () => {
		const { handoffs } = handoffsFixture({ unclaimedMilliseconds: 20 });
		await handoffs.register(registration());

		await eventually(() => JSON.stringify(handoffs.statusOf('handoff-1').body).includes('expired'));

		expect(handoffs.statusOf('handoff-1').body).toEqual({ status: 'expired', place: 'company', signInOrigin: 'https://portal.example.com' });
	});

	test('a hand-over no session claimed ends without a report, since no run is parked on it', async () => {
		const ended: EndedHandoff[] = [];
		const { handoffs } = handoffsFixture({ unclaimedMilliseconds: 20, whenEnded: (handoff) => ended.push(handoff) });
		await handoffs.register(registration());

		await eventually(() => JSON.stringify(handoffs.statusOf('handoff-1').body).includes('expired'));

		expect(ended).toEqual([]);
	});

	test('a hand-over finished after a relay restart still reports its end to the session that claimed it', async () => {
		const first = await openedHandoff();
		const endedAfterTheRestart: EndedHandoff[] = [];
		const restarted = new BrowserHandoffs({ ...first.settings, whenEnded: (handoff) => endedAfterTheRestart.push(handoff) });
		await restarted.restore();

		await restarted.serve(handoffFinishCapability, { handoffID: 'handoff-1', outcome: 'done' }, requester.memberID);

		expect(endedAfterTheRestart).toEqual([{ handoffID: 'handoff-1', sessionID: claimingSessionID }]);
		expect(first.ended).toEqual([]);
		first.handoffs.close();
		restarted.close();
	});

	test('a hand-over closed unfinished ends as abandoned, tells the page, and reports nothing to the session', async () => {
		const { handoffs, delivered, ended, page } = await openedHandoff();
		await handoffs.serve(handoffWatchCapability, { handoffID: 'handoff-1' }, requester.memberID);

		await handoffs.closeUnfinished('handoff-1');
		await handoffs.closeUnfinished('handoff-nobody-registered');

		expect(handoffs.statusOf('handoff-1').body).toEqual({ status: 'abandoned', place: 'company', signInOrigin: 'https://portal.example.com' });
		expect(delivered).toContainEqual({ event: { kind: handoffEndedEventKind, handoffID: 'handoff-1', status: 'abandoned' }, memberID: requester.memberID });
		expect(ended).toEqual([]);
		await Bun.sleep(10);
		expect(page.isOpen).toBe(false);
	});

	test('a step on the requester’s desktop is shown as what to do, with no screen, and ends as any other', async () => {
		const { handoffs, ended } = await openedHandoff();
		const offered = { ...registration(), handoffID: 'handoff-2', place: 'desktop', app: '키체인 접근', signInOrigin: undefined };
		expect((await handoffs.register(offered)).status).toBe(201);
		await handoffs.claim('handoff-2', requester.email, claimingSessionID);

		const watched = await handoffs.serve(handoffWatchCapability, { handoffID: 'handoff-2' }, requester.memberID);
		const typed = await handoffs.serve(handoffInputCapability, { handoffID: 'handoff-2', inputs: [{ type: 'text', text: 'x' }] }, requester.memberID);
		await handoffs.serve(handoffFinishCapability, { handoffID: 'handoff-2', outcome: 'done' }, requester.memberID);

		expect(watched.body).toMatchObject({ place: 'desktop', step: 'sign in to the vendor portal', app: '키체인 접근' });
		expect(watched.body).not.toHaveProperty('viewport');
		expect(typed.status).toBe(400);
		expect(handoffs.statusOf('handoff-2').body).toMatchObject({ status: 'done', place: 'desktop' });
		expect(ended.map(({ handoffID }) => handoffID)).toEqual(['handoff-2']);
		handoffs.close();
	});

	test('a browser in its own window on the requester’s computer is handed over as a step there, with no screen, also after a relay restart', async () => {
		const opened: unknown[] = [];
		const { handoffs, settings } = await openedHandoff({
			openPage: async (...asked) => {
				opened.push(asked);
				throw new Error('a hand-over in its own window opens no screen');
			}
		});
		const offered = { ...registration(), handoffID: 'handoff-9', place: 'requester', isWindowed: true };
		expect((await handoffs.register(offered)).status).toBe(201);
		await handoffs.claim('handoff-9', requester.email, claimingSessionID);

		const watched = await handoffs.serve(handoffWatchCapability, { handoffID: 'handoff-9' }, requester.memberID);
		const typed = await handoffs.serve(handoffInputCapability, { handoffID: 'handoff-9', inputs: [{ type: 'text', text: 'x' }] }, requester.memberID);
		const restarted = new BrowserHandoffs(settings);
		await restarted.restore();
		const watchedAfterRestart = await restarted.serve(handoffWatchCapability, { handoffID: 'handoff-9' }, requester.memberID);

		expect(watched.body).toMatchObject({ place: 'desktop', app: 'Chrome', step: 'sign in to the vendor portal' });
		expect(watched.body).not.toHaveProperty('viewport');
		expect(typed.status).toBe(400);
		expect(opened).toEqual([]);
		expect(handoffs.statusOf('handoff-9').body).toMatchObject({ place: 'requester' });
		expect(watchedAfterRestart.body).toMatchObject({ place: 'desktop', app: 'Chrome' });
		handoffs.close();
		restarted.close();
	});

	test('a secret is asked for on a page with no screen, and its requirement, whose it is included, outlives a relay restart', async () => {
		const { handoffs, settings } = await openedHandoff();
		const requirement = { owner: 'company', name: 'github', purpose: 'GitHub 로그인', bindingKind: 'origin', bindingTarget: 'https://github.com', plainFields: ['아이디'], secretFields: ['비밀번호'] };
		const offered = { ...registration(), handoffID: 'handoff-3', place: 'secret', signInOrigin: undefined, requirement };
		expect((await handoffs.register(offered)).status).toBe(201);
		expect((await handoffs.register({ ...offered, handoffID: 'handoff-4', requirement: { ...requirement, secretFields: [] } })).status).toBe(400);
		await handoffs.claim('handoff-3', requester.email, claimingSessionID);
		handoffs.close();

		const restarted = new BrowserHandoffs(settings);
		await restarted.restore();
		const watched = await restarted.serve(handoffWatchCapability, { handoffID: 'handoff-3' }, requester.memberID);
		const typed = await restarted.serve(handoffInputCapability, { handoffID: 'handoff-3', inputs: [{ type: 'text', text: 'x' }] }, requester.memberID);

		expect(watched.body).toMatchObject({ place: 'secret', requirement });
		expect(watched.body).not.toHaveProperty('viewport');
		expect(typed.status).toBe(400);
		restarted.close();
	});

	test('a connection page shows what the person consents to, and ends done only with the code its authorization server sent back, which a restarted relay still answers', async () => {
		const { handoffs, settings, page, ended } = await openedHandoff();
		const redirect = { plugin: 'sample-calendar', server: 'calendar', host: 'accounts.example.com', scopes: ['calendar.events'], authorizationURL: 'https://accounts.example.com/authorize?state=handoff-5' };
		const offered = { ...registration(), handoffID: 'handoff-5', place: 'redirect', signInOrigin: undefined, redirect };
		expect((await handoffs.register({ ...offered, handoffID: 'handoff-6', redirect: { ...redirect, authorizationURL: 'http://accounts.example.com/authorize' } })).status).toBe(400);
		expect((await handoffs.register(offered)).status).toBe(201);
		await handoffs.claim('handoff-5', requester.email, claimingSessionID);

		const watched = await handoffs.serve(handoffWatchCapability, { handoffID: 'handoff-5' }, requester.memberID);
		const withoutACode = await handoffs.serve(handoffFinishCapability, { handoffID: 'handoff-5', outcome: 'done' }, requester.memberID);
		const fromAStranger = await handoffs.serve(handoffFinishCapability, { handoffID: 'handoff-5', outcome: 'done', code: 'code-from-elsewhere' }, stranger.memberID);
		const finished = await handoffs.serve(handoffFinishCapability, { handoffID: 'handoff-5', outcome: 'done', code: 'code-1' }, requester.memberID);

		expect(watched.body).toMatchObject({ place: 'redirect', redirect });
		expect(watched.body).not.toHaveProperty('viewport');
		expect(page.sent).toEqual([]);
		expect(withoutACode.status).toBe(400);
		expect(fromAStranger.status).toBe(403);
		expect(finished.status).toBe(200);
		expect(handoffs.statusOf('handoff-5').body).toEqual({ status: 'done', place: 'redirect', signInOrigin: '', code: 'code-1' });
		expect(ended.map(({ handoffID }) => handoffID)).toEqual(['handoff-5']);
		await eventually(() => readFileSync(settings.filePath, 'utf8').includes('"done"'));
		const restarted = new BrowserHandoffs(settings);
		await restarted.restore();
		expect(restarted.statusOf('handoff-5').body).toEqual({ status: 'done', place: 'redirect', signInOrigin: '', code: 'code-1' });
		handoffs.close();
		restarted.close();
	});

	test('a connection the person declined ends abandoned with no code to read', async () => {
		const { handoffs } = await openedHandoff();
		const redirect = { plugin: 'sample-calendar', server: 'calendar', host: 'accounts.example.com', scopes: [], authorizationURL: 'https://accounts.example.com/authorize' };
		await handoffs.register({ ...registration(), handoffID: 'handoff-7', place: 'redirect', redirect });
		await handoffs.claim('handoff-7', requester.email, claimingSessionID);

		await handoffs.serve(handoffFinishCapability, { handoffID: 'handoff-7', outcome: 'abandoned' }, requester.memberID);

		expect(handoffs.statusOf('handoff-7').body).toEqual({ status: 'abandoned', place: 'redirect', signInOrigin: 'https://portal.example.com' });
		handoffs.close();
	});

	test('a page on the requester’s own computer is opened there, also after a relay restart', async () => {
		const opened: unknown[] = [];
		const page = new FakePage();
		const { handoffs, settings } = handoffsFixture({
			openPage: async (...asked) => {
				opened.push(asked);
				return page;
			}
		});
		expect((await handoffs.register({ ...registration(), place: 'requester' })).status).toBe(201);
		await handoffs.claim('handoff-1', requester.email, claimingSessionID);
		const restarted = new BrowserHandoffs(settings);
		await restarted.restore();

		await restarted.serve(handoffWatchCapability, { handoffID: 'handoff-1' }, requester.memberID);

		expect(opened).toEqual([['requester', requester.email]]);
		expect(restarted.statusOf('handoff-1').body).toMatchObject({ place: 'requester' });
		handoffs.close();
		restarted.close();
	});

	test('a page too wide for the watcher is laid out as wide as it needs, in the watcher’s shape', async () => {
		const page = new FakePage();
		const sendPlain = page.send.bind(page);
		page.send = async (method, params = {}) =>
			String(params.expression).includes('scrollWidth') ? { result: { value: 1000 } } : sendPlain(method, params);
		const { handoffs } = await openedHandoff({ openPage: async () => page });

		const watched = await handoffs.serve(handoffWatchCapability, { handoffID: 'handoff-1', viewport: { width: 400, height: 700 } }, requester.memberID);
		const watchedAgain = await handoffs.serve(handoffWatchCapability, { handoffID: 'handoff-1', viewport: { width: 400, height: 700 } }, requester.memberID);

		expect(watched.body).toMatchObject({ viewport: { width: 1000, height: 1750 } });
		expect(watchedAgain.body).toMatchObject({ viewport: { width: 1000, height: 1750 } });
		expect(page.methods().filter((method) => method === 'Page.startScreencast')).toHaveLength(1);
		handoffs.close();
	});

	test('a phone turned while a page loads ends at the size it was turned to', async () => {
		const page = new FakePage();
		const listeners: ((event: DevtoolsEvent) => void)[] = [];
		page.onEvent = (listener) => void listeners.push(listener);
		const sendPlain = page.send.bind(page);
		page.send = async (method, params) => {
			await Bun.sleep(1);
			return sendPlain(method, params);
		};
		const { handoffs } = await openedHandoff({ openPage: async () => page });
		const watchAt = (width: number, height: number) =>
			handoffs.serve(handoffWatchCapability, { handoffID: 'handoff-1', viewport: { width, height } }, requester.memberID);
		await watchAt(390, 700);

		for (const listener of listeners) listener({ method: 'Page.loadEventFired', params: {} });
		await watchAt(844, 390);
		await Bun.sleep(30);

		const lastSize = page.sent.filter(({ method }) => method === 'Emulation.setDeviceMetricsOverride').at(-1)?.params;
		expect(lastSize).toMatchObject({ width: 844, height: 390 });
		handoffs.close();
	});

	test('a field inside a frame is named where it is on the whole page, and only as far as the frame shows it', async () => {
		const page = new FakePage();
		const sendPlain = page.send.bind(page);
		page.send = async (method, params = {}) => {
			if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'top' }, childFrames: [{ frame: { id: 'sign-in' } }] } };
			if (method === 'DOM.getFrameOwner') return { backendNodeId: 7 };
			if (method === 'DOM.getBoxModel') return { model: { content: [100, 200, 300, 200, 300, 260, 100, 260] } };
			if (method === 'Page.createIsolatedWorld') return { executionContextId: 3 };
			if (params.contextId === 3) return { result: { value: JSON.stringify([[10, 20, 250, 30], [10, 80, 50, 20]]) } };
			return sendPlain(method, params);
		};
		const { handoffs, delivered } = await openedHandoff({ openPage: async () => page });

		await handoffs.serve(handoffWatchCapability, { handoffID: 'handoff-1' }, requester.memberID);

		await eventually(() => delivered.some(({ event }) => JSON.stringify(event.fields) === '[[110,220,190,30]]'));
		expect(delivered.at(-1)?.event.fields).toEqual([[110, 220, 190, 30]]);
		handoffs.close();
	});

	test('an open hand-over survives a relay restart', async () => {
		const first = await openedHandoff();
		const restarted = new BrowserHandoffs(first.settings);

		await restarted.restore();

		expect(restarted.statusOf('handoff-1').body).toEqual({ status: 'open', place: 'company', signInOrigin: 'https://portal.example.com' });
		expect(await restarted.claim('handoff-1', requester.email, claimingSessionID)).toBe('open');
		first.handoffs.close();
		restarted.close();
	});

	test('the requester is told which conversation asked, while the hand-over is open, as it ends and after it ended', async () => {
		const { handoffs, settings } = handoffsFixture();
		const conversation = { conversationID: 'conversation-1', threadID: 'buzz:conversation-1:message-1', isDirect: true };
		await handoffs.register({ ...registration(), place: 'desktop' });
		await handoffs.claim('handoff-1', requester.email, claimingSessionID, conversation);
		const restarted = new BrowserHandoffs(settings);
		await restarted.restore();

		const watched = await restarted.serve(handoffWatchCapability, { handoffID: 'handoff-1' }, requester.memberID);
		const finished = await restarted.serve(handoffFinishCapability, { handoffID: 'handoff-1', outcome: 'done' }, requester.memberID);
		const reopened = await restarted.serve(handoffWatchCapability, { handoffID: 'handoff-1' }, requester.memberID);
		const reopenedByAStranger = await restarted.serve(handoffWatchCapability, { handoffID: 'handoff-1' }, stranger.memberID);

		expect(watched.body).toMatchObject({ conversation });
		expect(finished.body).toEqual({ status: 'done', conversation });
		expect(reopened).toEqual({ status: 404, body: { error: 'this browser hand-over is no longer open', conversation } });
		expect(reopenedByAStranger).toEqual({ status: 404, body: { error: 'this browser hand-over is no longer open' } });
		handoffs.close();
		restarted.close();
	});

	test('a hand-over that ended before its question was put again is claimed as ended', async () => {
		const { handoffs } = await openedHandoff();
		await handoffs.serve(handoffFinishCapability, { handoffID: 'handoff-1', outcome: 'done' }, requester.memberID);

		expect(await handoffs.claim('handoff-1', requester.email, claimingSessionID)).toBe('ended');
		expect(await handoffs.claim('handoff-unknown', requester.email, claimingSessionID)).toBe('ended');
	});

	test('a browser the requester took themselves is open at once and is not let go for want of a question', async () => {
		const { handoffs, page } = handoffsFixture({ unclaimedMilliseconds: 5 });

		await handoffs.register({ ...registration(), isTakenOver: true });
		await Bun.sleep(20);
		const watched = await handoffs.serve(handoffWatchCapability, { handoffID: 'handoff-1' }, requester.memberID);

		expect(watched.body).toMatchObject({ isTakenOver: true });
		expect(page.methods()).toContain('Page.startScreencast');
		handoffs.close();
	});
});

describe('the hand-overs a member is asked about outside their page', () => {
	const signIn = { place: 'requester', signInOrigin: 'https://portal.example.com' };
	const secret = {
		place: 'secret',
		requirement: { name: 'SAMPLE_API_KEY', purpose: 'read the sample ledger', bindingKind: 'plugin', bindingTarget: 'sample', plainFields: [], secretFields: ['value'] }
	};
	const redirect = {
		place: 'redirect',
		redirect: { plugin: 'sample', server: 'ledger', host: 'ledger.example.com', scopes: ['read'], authorizationURL: 'https://ledger.example.com/authorize?state=kept' }
	};
	const desktop = { place: 'desktop', app: 'Finder' };

	async function openedAs(handoffID: string, place: Record<string, unknown>, isClaimed = true) {
		const ended: EndedHandoff[] = [];
		const { handoffs } = handoffsFixture({ whenEnded: (handoff) => ended.push(handoff) });
		expect((await handoffs.register({ ...registration(), signInOrigin: '', ...place, handoffID })).status).toBe(201);
		if (isClaimed) await handoffs.claim(handoffID, requester.email, claimingSessionID);
		return { handoffs, ended };
	}

	test.each([
		['browser', signIn, 'https://portal.example.com', false],
		['desktop', { ...signIn, isWindowed: true }, 'https://portal.example.com', true],
		['browser', { ...signIn, isTakenOver: true }, 'https://portal.example.com', true],
		['desktop', desktop, 'Finder', true],
		['secret', secret, 'SAMPLE_API_KEY', false],
		['connection', redirect, 'ledger', false]
	])('a %s step says what it is about, where to take it and nothing secret', async (kind, place, subject, canBeMarkedDone) => {
		const { handoffs } = await openedAs('handoff-1', place);

		const { status, body } = handoffs.waitingFor({ requesterEmail: 'Sample@Example.com' });

		expect(status).toBe(200);
		expect(body).toEqual({
			handoffs: [
				{
					handoffID: 'handoff-1',
					kind,
					step: 'sign in to the vendor portal',
					subject,
					expiresAt: expect.any(String),
					pageURL: 'https://intern.example.com/handoff/handoff-1',
					canBeMarkedDone
				}
			]
		});
		expect(JSON.stringify(body)).not.toContain('authorize?');
	});

	test('nobody else is told of it, and one nobody opened yet is not listed', async () => {
		const { handoffs } = await openedAs('handoff-1', desktop);
		expect(handoffs.waitingFor({ requesterEmail: stranger.email }).body).toEqual({ handoffs: [] });
		expect(handoffs.waitingFor({}).status).toBe(400);

		const unclaimed = await openedAs('handoff-2', desktop, false);
		expect(unclaimed.handoffs.waitingFor({ requesterEmail: requester.email }).body).toEqual({ handoffs: [] });
	});

	test('nobody else ends it, by its id or without one', async () => {
		const { handoffs, ended } = await openedAs('handoff-1', desktop);

		for (const asked of [
			{ handoffID: 'handoff-1', requesterEmail: stranger.email, outcome: 'done' },
			{ handoffID: 'handoff-1', requesterEmail: stranger.email, outcome: 'abandoned' },
			{ handoffID: 'handoff-1', outcome: 'abandoned' },
			{ requesterEmail: requester.email, outcome: 'abandoned' }
		]) {
			expect((await handoffs.endAsAsked(asked)).status).toBe(404);
		}
		expect(ended).toEqual([]);
		expect(handoffs.statusOf('handoff-1').body).toMatchObject({ status: 'open' });
	});

	test('a step on the requester’s own computer ends done, and the turn waiting on it goes on', async () => {
		const { handoffs, ended } = await openedAs('handoff-1', desktop);

		expect(await handoffs.endAsAsked({ handoffID: 'handoff-1', requesterEmail: requester.email, outcome: 'done' })).toEqual({
			status: 200,
			body: { handoffID: 'handoff-1', outcome: 'done' }
		});
		expect(ended).toEqual([{ handoffID: 'handoff-1', sessionID: claimingSessionID }]);
		expect(handoffs.statusOf('handoff-1').body).toMatchObject({ status: 'done' });
		expect((await handoffs.endAsAsked({ handoffID: 'handoff-1', requesterEmail: requester.email, outcome: 'done' })).status).toBe(404);
	});

	test.each([['sign-in', signIn], ['secret', secret], ['connection', redirect]])(
		'a %s is finished on its page alone, and may be given up from anywhere',
		async (_name, place) => {
			const { handoffs, ended } = await openedAs('handoff-1', place);
			const asked = { handoffID: 'handoff-1', requesterEmail: requester.email };

			const refused = await handoffs.endAsAsked({ ...asked, outcome: 'done' });
			expect(refused.status).toBe(409);
			expect(JSON.stringify(refused.body)).toContain('https://intern.example.com/handoff/handoff-1');
			expect((await handoffs.endAsAsked({ ...asked, outcome: 'expired' })).status).toBe(400);
			expect(ended).toEqual([]);

			expect((await handoffs.endAsAsked({ ...asked, outcome: 'abandoned' })).status).toBe(200);
			expect(handoffs.statusOf('handoff-1').body).toMatchObject({ status: 'abandoned' });
		}
	);
});
