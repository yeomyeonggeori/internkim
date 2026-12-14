import { NoBrowserToShow, reasonIn, type AskAboutBrowser, type BrowserPlace } from './browser-screens';
import type { DevtoolsEvent } from './devtools-page';
import { jpegQuality, PageFrames, recordOf, textOf, type DevtoolsConnection, type Viewport } from './page-frames';

export const screenWatchCapability = 'person.browser.screen.watch';
export const screenTakeOverCapability = 'person.browser.screen.take_over';
export const screenFrameEventKind = 'browser.screen.frame';
export const screenStepEventKind = 'browser.screen.step';
export const screenClosedEventKind = 'browser.screen.closed';
export const shownStepMethod = 'Internkim.step';

const screenCapabilities = new Set([screenWatchCapability, screenTakeOverCapability]);

export function isBrowserScreenCapability(capability: string): boolean {
	return screenCapabilities.has(capability);
}

export type WatchedScreensSettings = {
	ask: AskAboutBrowser;
	openPage: (place: BrowserPlace, requesterEmail: string) => Promise<DevtoolsConnection>;
	deliver: (event: Record<string, unknown>, memberID: string) => void;
	emailOfMember: (memberID: string) => Promise<string | null>;
	now?: () => number;
	report?: (line: string) => void;
};

type Served = { status: number; body: unknown };

type Watched = { frames: PageFrames; place: BrowserPlace };

export class WatchedScreens {
	private readonly byMember = new Map<string, Promise<Watched>>();
	private readonly report: (line: string) => void;

	constructor(private readonly settings: WatchedScreensSettings) {
		this.report = settings.report ?? ((line) => console.log(line));
	}

	async serve(capability: string, memberID: string): Promise<Served> {
		const email = (await this.settings.emailOfMember(memberID))?.trim().toLowerCase();
		if (!email) return { status: 403, body: { error: 'this browser is shown only to the person it was opened for' } };
		return capability === screenTakeOverCapability ? this.takeOver(memberID, email) : this.watch(memberID, email);
	}

	private async watch(memberID: string, email: string): Promise<Served> {
		const looked = await this.settings.ask('look', email);
		const { place, handoffID } = recordOf(looked.body);
		if (looked.status !== 200 || handoffID) {
			await this.stopWatching(memberID);
			return looked.status === 200 ? { status: 200, body: { handoffID } } : looked;
		}
		if (place !== 'company' && place !== 'requester') return { status: 502, body: { error: reasonIn(looked) } };
		try {
			const watched = await this.watchedBy(memberID, email, place);
			watched.frames.renewLease();
			watched.frames.captureNow();
			return { status: 200, body: { place } };
		} catch (failure) {
			const status = failure instanceof NoBrowserToShow ? 404 : 502;
			return { status, body: { error: failure instanceof Error ? failure.message : String(failure) } };
		}
	}

	private async takeOver(memberID: string, email: string): Promise<Served> {
		const taken = await this.settings.ask('take-over', email);
		if (taken.status === 200) await this.stopWatching(memberID);
		return taken;
	}

	private async watchedBy(memberID: string, email: string, place: BrowserPlace): Promise<Watched> {
		const earlier = this.byMember.get(memberID);
		const known = await earlier?.catch(() => undefined);
		if (known?.frames.isLive && known.place === place) return known;
		if (this.byMember.get(memberID) !== earlier) return this.watchedBy(memberID, email, place);
		known?.frames.stop();
		const opening = this.open(memberID, email, place);
		this.byMember.set(memberID, opening);
		opening.catch(() => {
			if (this.byMember.get(memberID) === opening) this.byMember.delete(memberID);
		});
		return opening;
	}

	private async stopWatching(memberID: string): Promise<void> {
		const watched = await this.byMember.get(memberID)?.catch(() => undefined);
		this.byMember.delete(memberID);
		watched?.frames.stop();
	}

	private async open(memberID: string, email: string, place: BrowserPlace): Promise<Watched> {
		const page = await this.settings.openPage(place, email);
		try {
			return await this.watchPage(page, memberID, place);
		} catch (failure) {
			page.close();
			throw failure;
		}
	}

	private async watchPage(page: DevtoolsConnection, memberID: string, place: BrowserPlace): Promise<Watched> {
		const deliver = (event: Record<string, unknown>) => this.settings.deliver(event, memberID);
		let viewport = await viewportOf(page);
		const frames = new PageFrames({
			name: 'the browser being watched',
			page,
			onFrame: (frame) => deliver({ kind: screenFrameEventKind, ...frame, ...viewport }),
			whenStopped: () => deliver({ kind: screenClosedEventKind }),
			lastCommands: ['Page.stopScreencast'],
			now: this.settings.now ?? Date.now,
			report: this.report
		});
		page.onEvent((event) => {
			viewport = viewportIn(event) ?? viewport;
			if (hasLeftThisPage(event)) return frames.stop();
			if (event.method !== shownStepMethod) return;
			deliver({ kind: screenStepEventKind, ...event.params });
			if (event.params.isDone === true) frames.captureSoon();
		});
		frames.renewLease();
		await frames.start();
		await page.send('Page.startScreencast', { format: 'jpeg', quality: jpegQuality });
		return { frames, place };
	}
}

async function viewportOf(page: DevtoolsConnection): Promise<Viewport> {
	const { cssLayoutViewport } = await page.send('Page.getLayoutMetrics');
	const { clientWidth, clientHeight } = recordOf(cssLayoutViewport);
	return sizeOf(clientWidth, clientHeight) ?? { width: 1280, height: 800 };
}

function viewportIn(event: DevtoolsEvent): Viewport | null {
	if (event.method !== 'Page.screencastFrame') return null;
	const { deviceWidth, deviceHeight } = recordOf(event.params.metadata);
	return sizeOf(deviceWidth, deviceHeight);
}

function sizeOf(width: unknown, height: unknown): Viewport | null {
	return typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0 ? { width, height } : null;
}

function hasLeftThisPage(event: DevtoolsEvent): boolean {
	return event.method === 'Page.screencastVisibilityChanged' && event.params.visible === false;
}
