import { DevtoolsPage } from './devtools-page';
import type { LocalScreens, ScreenBeingWatched } from './local-screens';
import { openRelaySocket, type RelaySocketOpener } from './messenger-streams';
import { joinedSocket } from './page-socket';

export type BrowserPlace = 'company' | 'requester';

export type BrowserQuestion = 'look' | 'show' | 'take-over';

export type AskAboutBrowser = (
	question: BrowserQuestion,
	requesterEmail: string,
	asked?: Record<string, unknown>
) => Promise<{ status: number; body: unknown }>;

export type BrowserScreensSettings = {
	gatewayURL: string | undefined;
	companyID: string;
	hostAccessToken: () => Promise<string>;
	local: LocalScreens;
	ask: AskAboutBrowser;
	openSocket?: RelaySocketOpener;
};

export class NoBrowserToShow extends Error {}

export class BrowserScreens {
	constructor(private readonly settings: BrowserScreensSettings) {}

	async open(place: BrowserPlace, requesterEmail: string): Promise<DevtoolsPage> {
		const screenID = crypto.randomUUID();
		const watched = place === 'company' ? this.settings.local.watch(screenID) : await this.watchThroughTheGateway(screenID);
		const answered = await this.settings.ask('show', requesterEmail, { place, screenURL: watched.screenURL });
		if (answered.status === 200) return new DevtoolsPage(await watched.joined);
		watched.giveUp();
		const reason = reasonIn(answered);
		throw answered.status === 404 ? new NoBrowserToShow(reason) : new Error(`the browser was not shown: ${reason}`);
	}

	private async watchThroughTheGateway(screenID: string): Promise<ScreenBeingWatched> {
		const { gatewayURL, companyID, hostAccessToken, openSocket = openRelaySocket } = this.settings;
		if (!gatewayURL) throw new Error("this relay has no gateway, so it cannot reach the requester's computer");
		const company = `${gatewayURL.replace(/^http/, 'ws').replace(/\/+$/, '')}/company/${encodeURIComponent(companyID)}`;
		const socket = await joinedSocket(openSocket(`${company}/screen-watch/${screenID}`, { Authorization: `Bearer ${await hostAccessToken()}` }));
		return { screenURL: `${company}/screen/${screenID}`, joined: Promise.resolve(socket), giveUp: () => socket.close() };
	}
}

export function reasonIn(answered: { status: number; body: unknown }): string {
	const { body } = answered;
	const error = typeof body === 'object' && body !== null && 'error' in body ? body.error : undefined;
	return typeof error === 'string' && error !== '' ? error : `it answered ${answered.status}`;
}
