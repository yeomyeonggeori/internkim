import { describe, expect, test } from 'bun:test';
import type { BrowserQuestion } from './browser-screens';
import type { DevtoolsEvent } from './devtools-page';
import type { DevtoolsConnection } from './page-frames';
import {
	screenClosedEventKind,
	screenFrameEventKind,
	screenStepEventKind,
	screenTakeOverCapability,
	screenWatchCapability,
	shownStepMethod,
	WatchedScreens
} from './watched-screens';

class WatchedPage implements DevtoolsConnection {
	isOpen = true;
	readonly sent: string[] = [];
	private readonly listeners: ((event: DevtoolsEvent) => void)[] = [];

	async send(method: string): Promise<Record<string, unknown>> {
		this.sent.push(method);
		if (method === 'Page.captureScreenshot') return { data: `picture-${this.sent.length}` };
		if (method === 'Runtime.evaluate') return { result: { value: 'https://portal.example.com/orders' } };
		if (method === 'Page.getLayoutMetrics') return { cssLayoutViewport: { clientWidth: 1920, clientHeight: 1080 } };
		return {};
	}

	onEvent(listener: (event: DevtoolsEvent) => void): void {
		this.listeners.push(listener);
	}

	whenClosed(): void {}

	close(): void {
		this.isOpen = false;
	}

	happens(method: string, params: Record<string, unknown>): void {
		for (const listener of this.listeners) listener({ method, params });
	}
}

const memberID = 'member-sample';

function watchedFixture() {
	const pages: WatchedPage[] = [];
	const delivered: { event: Record<string, unknown>; memberID: string }[] = [];
	const asked: [BrowserQuestion, string][] = [];
	const answers: Record<BrowserQuestion, { status: number; body: unknown }> = {
		look: { status: 200, body: { place: 'company' } },
		show: { status: 200, body: {} },
		'take-over': { status: 200, body: { place: 'company', handoffID: 'handoff-1' } }
	};
	const screens = new WatchedScreens({
		ask: async (question, email) => {
			asked.push([question, email]);
			return answers[question];
		},
		openPage: async () => {
			const page = new WatchedPage();
			pages.push(page);
			return page;
		},
		deliver: (event, memberID) => delivered.push({ event, memberID }),
		emailOfMember: async (member) => (member === memberID ? 'Sample@example.com' : null),
		report: () => undefined
	});
	const kinds = () => delivered.map(({ event }) => event.kind);
	return { screens, pages, delivered, asked, answers, kinds };
}

describe('WatchedScreens', () => {
	test('shows a person the page as the agent has it, and never resizes or types in it', async () => {
		const { screens, pages, delivered, asked } = watchedFixture();

		const watched = await screens.serve(screenWatchCapability, memberID);
		await screens.serve(screenWatchCapability, memberID);
		await Bun.sleep(5);

		expect(watched).toEqual({ status: 200, body: { place: 'company' } });
		expect(asked[0]).toEqual(['look', 'sample@example.com']);
		expect(pages).toHaveLength(1);
		expect(pages[0]?.sent.filter((method) => method.startsWith('Emulation.') || method.startsWith('Input.'))).toEqual([]);
		expect(delivered[0]).toMatchObject({ memberID, event: { kind: screenFrameEventKind, width: 1920, height: 1080, url: 'https://portal.example.com/orders' } });
	});

	test('tells where a step happens and draws the page again once it is done', async () => {
		const { screens, pages, delivered, kinds } = watchedFixture();
		await screens.serve(screenWatchCapability, memberID);
		await Bun.sleep(5);
		const before = kinds().filter((kind) => kind === screenFrameEventKind).length;
		const box = { x: 10, y: 20, width: 80, height: 30 };

		pages[0]?.happens(shownStepMethod, { command: 'click', box, isDone: true });
		await Bun.sleep(120);

		expect(delivered.map(({ event }) => event)).toContainEqual({ kind: screenStepEventKind, command: 'click', box, isDone: true });
		expect(kinds().filter((kind) => kind === screenFrameEventKind).length).toBeGreaterThan(before);
	});

	test('follows the agent to a tab it opened', async () => {
		const { screens, pages, kinds } = watchedFixture();
		await screens.serve(screenWatchCapability, memberID);

		pages[0]?.happens('Page.screencastVisibilityChanged', { visible: false });
		await screens.serve(screenWatchCapability, memberID);

		expect(kinds()).toContain(screenClosedEventKind);
		expect(pages).toHaveLength(2);
		expect(pages[1]?.isOpen).toBe(true);
	});

	test('a browser the person took, here or elsewhere, is no longer watched and is named by its hand-over', async () => {
		const { screens, pages, answers } = watchedFixture();
		await screens.serve(screenWatchCapability, memberID);

		const taken = await screens.serve(screenTakeOverCapability, memberID);
		answers.look = { status: 200, body: { place: 'company', handoffID: 'handoff-1' } };
		const watchedAgain = await screens.serve(screenWatchCapability, memberID);
		await Bun.sleep(5);

		expect(taken.body).toMatchObject({ handoffID: 'handoff-1' });
		expect(watchedAgain).toEqual({ status: 200, body: { handoffID: 'handoff-1' } });
		expect(pages.map(({ isOpen }) => isOpen)).toEqual([false]);
	});

	test('a page that cannot be shown is let go, and asking again at the same moment opens one', async () => {
		const { screens, pages } = watchedFixture();
		const sendPlain = WatchedPage.prototype.send;
		WatchedPage.prototype.send = async () => Promise.reject(new Error('the device browser did not answer in time'));
		const failed = await screens.serve(screenWatchCapability, memberID);
		WatchedPage.prototype.send = sendPlain;

		await Promise.all([screens.serve(screenWatchCapability, memberID), screens.serve(screenWatchCapability, memberID)]);

		expect(failed.status).toBe(502);
		expect(pages.map(({ isOpen }) => isOpen)).toEqual([false, true]);
	});

	test('answers as not found when no browser is open, and refuses someone this company does not know', async () => {
		const { screens, answers, pages } = watchedFixture();
		answers.look = { status: 404, body: { error: 'no browser' } };

		expect((await screens.serve(screenWatchCapability, memberID)).status).toBe(404);
		expect((await screens.serve(screenWatchCapability, 'member-unknown')).status).toBe(403);
		expect(pages).toEqual([]);
	});
});
