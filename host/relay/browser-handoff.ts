import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { devtoolsCommandsFor, readHandoffInputs } from './browser-handoff-input';
import { defaultViewport, HandoffStream, readViewport } from './browser-handoff-stream';
import type { BrowserPlace } from './browser-screens';
import type { DevtoolsConnection, Viewport } from './page-frames';
import type { EndedHandoff, HandoffClaim, HandoffConversation } from './acp-session';
import { writeDurably } from './durable-write';

export const handoffsPath = '/browser-handoffs';
export const waitingHandoffsPath = `${handoffsPath}/waiting`;
export const handoffEndingPath = `${handoffsPath}/ending`;
export const handoffWatchCapability = 'person.browser.handoff.watch';
export const handoffInputCapability = 'person.browser.handoff.input';
export const handoffFinishCapability = 'person.browser.handoff.finish';
export const handoffEndedEventKind = 'browser.handoff.ended';

const handoffCapabilities = new Set([handoffWatchCapability, handoffInputCapability, handoffFinishCapability]);

export function isBrowserHandoffCapability(capability: string): boolean {
	return handoffCapabilities.has(capability);
}

export type HandoffStatus = 'waiting' | 'open' | 'done' | 'abandoned' | 'expired';

export type HandoffPlace = BrowserPlace | 'desktop' | 'secret' | 'redirect';

export type SecretRequirement = {
	owner?: string;
	name: string;
	purpose: string;
	bindingKind: string;
	bindingTarget: string;
	plainFields: string[];
	secretFields: string[];
};

export type RedirectRequirement = {
	plugin: string;
	server: string;
	host: string;
	scopes: string[];
	authorizationURL: string;
};

export type HandoffRegistration = {
	handoffID: string;
	requesterEmail: string;
	place: HandoffPlace;
	isTakenOver: boolean;
	step: string;
	app: string;
	signInOrigin: string;
	requirement: SecretRequirement | null;
	redirect: RedirectRequirement | null;
	expiresAt: number;
	isWindowed: boolean;
	status: HandoffStatus;
	sessionID?: string;
	conversation?: HandoffConversation;
	code?: string;
};

export type BrowserHandoffSettings = {
	appURL: string;
	filePath: string;
	openPage: (place: BrowserPlace, requesterEmail: string) => Promise<DevtoolsConnection>;
	deliver: (event: Record<string, unknown>, memberID: string) => void;
	emailOfMember: (memberID: string) => Promise<string | null>;
	whenEnded?: (ended: EndedHandoff) => void;
	now?: () => number;
	unclaimedMilliseconds?: number;
	report?: (line: string) => void;
};

export type Served = { status: number; body: unknown };

type WaitingHandoff = {
	handoffID: string;
	kind: 'browser' | 'desktop' | 'secret' | 'connection';
	step: string;
	subject: string;
	expiresAt: string;
	pageURL: string;
	canBeMarkedDone: boolean;
};

type LiveHandoff = {
	registration: HandoffRegistration;
	expiry: ReturnType<typeof setTimeout> | null;
	requesterMemberID: string | null;
	stream: HandoffStream | null;
	opening: Promise<HandoffStream> | null;
};

const defaultUnclaimedMilliseconds = 60_000;
const windowedBrowserName = 'Chrome';
const noLongerOpenMessage = 'this browser hand-over is no longer open';
const handoffPlaces: HandoffPlace[] = ['company', 'requester', 'desktop', 'secret', 'redirect'];
const finishedStatuses = new Set<HandoffStatus>(['done', 'abandoned', 'expired']);
const askedOutcomes = ['done', 'abandoned'] as const;

export class BrowserHandoffs {
	private readonly handoffs = new Map<string, LiveHandoff>();
	private readonly now: () => number;
	private readonly report: (line: string) => void;
	private writing: Promise<void> = Promise.resolve();

	constructor(private readonly settings: BrowserHandoffSettings) {
		this.now = settings.now ?? Date.now;
		this.report = settings.report ?? ((line) => console.log(line));
	}

	async restore(): Promise<void> {
		for (const registration of await this.readFromDisk()) this.keep(registration);
	}

	async register(offered: unknown): Promise<Served> {
		const registration = readRegistration(offered);
		if (!registration) return { status: 400, body: { error: 'a hand-over names its id, its requester, the browser and when it expires' } };
		if (this.handoffs.has(registration.handoffID)) return { status: 409, body: { error: 'this hand-over is already registered' } };
		this.keep(registration);
		if (registration.status === 'waiting') this.armUnclaimed(registration.handoffID);
		await this.persist();
		return { status: 201, body: { handoffID: registration.handoffID } };
	}

	statusOf(handoffID: string): Served {
		const handoff = this.handoffs.get(handoffID);
		if (!handoff) return { status: 404, body: { error: 'no such hand-over' } };
		const { status, place, signInOrigin, code } = handoff.registration;
		return { status: 200, body: { status, place, signInOrigin, ...(code ? { code } : {}) } };
	}

	linkOf(handoffID: string): string {
		return `${this.settings.appURL.replace(/\/+$/, '')}/handoff/${encodeURIComponent(handoffID)}`;
	}

	async claim(handoffID: string, requesterEmail: string, sessionID: string, conversation?: HandoffConversation): Promise<HandoffClaim> {
		const handoff = this.handoffs.get(handoffID);
		if (!handoff) return 'ended';
		if (handoff.registration.requesterEmail !== requesterEmail.trim().toLowerCase()) {
			this.report(`hand-over ${handoffID} was asked about in a session of someone other than its requester, so it was not opened`);
			return 'refused';
		}
		if (finishedStatuses.has(handoff.registration.status)) return 'ended';
		handoff.registration.sessionID = sessionID;
		handoff.registration.conversation = conversation;
		handoff.registration.status = 'open';
		await this.persist();
		return 'open';
	}

	async closeUnfinished(handoffID: string): Promise<void> {
		const handoff = this.handoffs.get(handoffID);
		if (!handoff) return;
		await this.finish(handoff, 'abandoned');
	}

	waitingFor(offered: unknown): Served {
		const requesterEmail = textOf(recordOf(offered).requesterEmail).toLowerCase();
		if (!requesterEmail) return { status: 400, body: { error: 'name whose hand-overs to list' } };
		const handoffs = [...this.handoffs.values()]
			.map((handoff) => handoff.registration)
			.filter((registration) => registration.status === 'open' && registration.requesterEmail === requesterEmail)
			.sort((one, other) => one.expiresAt - other.expiresAt)
			.map((registration) => this.waitingHandoffOf(registration));
		return { status: 200, body: { handoffs } };
	}

	async endAsAsked(offered: unknown): Promise<Served> {
		const asked = recordOf(offered);
		const outcome = askedOutcomes.find((candidate) => candidate === asked.outcome);
		if (!outcome) return { status: 400, body: { error: 'a hand-over ends done or abandoned' } };
		const handoff = this.handoffs.get(textOf(asked.handoffID));
		const requesterEmail = textOf(asked.requesterEmail).toLowerCase();
		if (handoff?.registration.status !== 'open' || handoff.registration.requesterEmail !== requesterEmail) {
			return { status: 404, body: { error: 'no hand-over with this id is waiting for the requester' } };
		}
		if (outcome === 'done' && !canBeMarkedDone(handoff.registration)) {
			const pageURL = this.linkOf(handoff.registration.handoffID);
			return { status: 409, body: { error: `this step is finished on its own page, ${pageURL}` } };
		}
		await this.end(handoff, outcome);
		return { status: 200, body: { handoffID: handoff.registration.handoffID, outcome } };
	}

	async serve(capability: string, body: Record<string, unknown>, memberID: string): Promise<Served> {
		const handoff = this.handoffs.get(textOf(body.handoffID));
		if (!handoff) return { status: 404, body: { error: noLongerOpenMessage } };
		const isTheRequester = await this.isTheRequester(handoff, memberID);
		if (handoff.registration.status !== 'open') return { status: 404, body: { error: noLongerOpenMessage, ...(isTheRequester ? conversationOf(handoff.registration) : {}) } };
		if (!isTheRequester) return { status: 403, body: { error: 'this browser was handed to someone else' } };
		if (capability === handoffWatchCapability) return this.watch(handoff, memberID, body.viewport);
		if (capability === handoffInputCapability) return this.takeInputs(handoff, memberID, body.inputs);
		const outcome = body.outcome === 'abandoned' ? 'abandoned' : 'done';
		if (handoff.registration.place === 'redirect' && outcome === 'done') {
			const code = textOf(body.code);
			if (!code) return { status: 400, body: { error: 'a connection ends done only with the code its authorization server sent back' } };
			handoff.registration.code = code;
		}
		await this.end(handoff, outcome);
		return { status: 200, body: { status: handoff.registration.status, ...conversationOf(handoff.registration) } };
	}

	close(): void {
		for (const handoff of this.handoffs.values()) {
			if (handoff.expiry) clearTimeout(handoff.expiry);
			handoff.stream?.frames.stop();
		}
	}

	private waitingHandoffOf(registration: HandoffRegistration): WaitingHandoff {
		return {
			handoffID: registration.handoffID,
			...whatWaitsIn(registration),
			step: registration.step,
			expiresAt: new Date(registration.expiresAt).toISOString(),
			pageURL: this.linkOf(registration.handoffID),
			canBeMarkedDone: canBeMarkedDone(registration)
		};
	}

	private keep(registration: HandoffRegistration): void {
		const handoff: LiveHandoff = { registration, expiry: null, requesterMemberID: null, stream: null, opening: null };
		this.handoffs.set(registration.handoffID, handoff);
		if (finishedStatuses.has(registration.status)) return;
		handoff.expiry = setTimeout(() => void this.end(handoff, 'expired'), Math.max(0, registration.expiresAt - this.now()));
	}

	private armUnclaimed(handoffID: string): void {
		setTimeout(() => {
			const handoff = this.handoffs.get(handoffID);
			if (handoff?.registration.status === 'waiting') void this.end(handoff, 'expired');
		}, this.settings.unclaimedMilliseconds ?? defaultUnclaimedMilliseconds);
	}

	private async isTheRequester(handoff: LiveHandoff, memberID: string): Promise<boolean> {
		if (handoff.requesterMemberID === memberID) return true;
		const email = (await this.settings.emailOfMember(memberID))?.trim().toLowerCase();
		if (!email || email !== handoff.registration.requesterEmail) return false;
		handoff.requesterMemberID = memberID;
		return true;
	}

	private async watch(handoff: LiveHandoff, memberID: string, offeredViewport: unknown): Promise<Served> {
		const { handoffID, place, isTakenOver, step, app, signInOrigin, requirement, redirect, expiresAt } = handoff.registration;
		const asked = { handoffID, place, isTakenOver, step, app, signInOrigin, expiresAt: new Date(expiresAt).toISOString(), ...(requirement ? { requirement } : {}), ...(redirect ? { redirect } : {}), ...conversationOf(handoff.registration) };
		if (handoff.registration.isWindowed) return { status: 200, body: { ...asked, place: 'desktop', app: windowedBrowserName } };
		const browserPlace = browserPlaceOf(place);
		if (!browserPlace) return { status: 200, body: asked };
		const stream = await this.streamFor(handoff, browserPlace, memberID, readViewport(offeredViewport));
		stream.frames.renewLease();
		stream.frames.captureNow();
		return { status: 200, body: { ...asked, viewport: stream.viewport } };
	}

	private async takeInputs(handoff: LiveHandoff, memberID: string, offered: unknown): Promise<Served> {
		const inputs = readHandoffInputs(offered);
		const browserPlace = handoff.registration.isWindowed ? null : browserPlaceOf(handoff.registration.place);
		if (!inputs || !browserPlace) return { status: 400, body: { error: 'inputs must be a non-empty list of browser inputs' } };
		const stream = await this.streamFor(handoff, browserPlace, memberID, null);
		stream.frames.renewLease();
		stream.take(inputs.flatMap(devtoolsCommandsFor));
		return { status: 200, body: { accepted: inputs.length } };
	}

	private async streamFor(handoff: LiveHandoff, place: BrowserPlace, memberID: string, viewport: Viewport | null): Promise<HandoffStream> {
		if (handoff.stream?.isLive && handoff.stream.memberID === memberID) {
			if (viewport) await handoff.stream.resize(viewport);
			return handoff.stream;
		}
		if (handoff.opening) return handoff.opening;
		handoff.opening = this.openStream(handoff, place, memberID, viewport).finally(() => {
			handoff.opening = null;
		});
		return handoff.opening;
	}

	private async openStream(handoff: LiveHandoff, place: BrowserPlace, memberID: string, viewport: Viewport | null): Promise<HandoffStream> {
		handoff.stream?.frames.stop();
		const stream = new HandoffStream({
			handoffID: handoff.registration.handoffID,
			memberID,
			page: await this.settings.openPage(place, handoff.registration.requesterEmail),
			deliver: this.settings.deliver,
			now: this.now,
			report: this.report
		});
		handoff.stream = stream;
		await stream.start(viewport ?? defaultViewport);
		return stream;
	}

	private async end(handoff: LiveHandoff, status: HandoffStatus): Promise<void> {
		if (!(await this.finish(handoff, status))) return;
		const sessionID = handoff.registration.sessionID;
		if (!sessionID) return;
		this.settings.whenEnded?.({ handoffID: handoff.registration.handoffID, sessionID });
	}

	private async finish(handoff: LiveHandoff, status: HandoffStatus): Promise<boolean> {
		if (finishedStatuses.has(handoff.registration.status)) return false;
		handoff.registration.status = status;
		if (handoff.expiry) clearTimeout(handoff.expiry);
		await this.persist();
		if (handoff.stream) {
			this.settings.deliver({ kind: handoffEndedEventKind, handoffID: handoff.registration.handoffID, status }, handoff.stream.memberID);
			handoff.stream.frames.stop();
		}
		this.report(`hand-over ${handoff.registration.handoffID} ended ${status}`);
		return true;
	}

	private persist(): Promise<void> {
		const kept = [...this.handoffs.values()].map((handoff) => handoff.registration).filter((registration) => this.isWorthKeeping(registration));
		this.writing = this.writing.then(async () => {
			await mkdir(dirname(this.settings.filePath), { recursive: true });
			await writeDurably(this.settings.filePath, JSON.stringify(kept));
		});
		return this.writing;
	}

	private isWorthKeeping(registration: HandoffRegistration): boolean {
		return !finishedStatuses.has(registration.status) || registration.expiresAt > this.now();
	}

	private async readFromDisk(): Promise<HandoffRegistration[]> {
		const written = await readFile(this.settings.filePath, 'utf8').catch(() => null);
		if (written === null) return [];
		try {
			const offered: unknown = JSON.parse(written);
			return Array.isArray(offered) ? offered.flatMap((entry) => readKeptRegistration(entry) ?? []) : [];
		} catch {
			this.report(`the hand-overs at ${this.settings.filePath} will not parse and were left in place`);
			return [];
		}
	}
}

function whatWaitsIn(registration: HandoffRegistration): Pick<WaitingHandoff, 'kind' | 'subject'> {
	const { place, isWindowed, app, signInOrigin, requirement, redirect } = registration;
	if (place === 'secret') return { kind: 'secret', subject: requirement?.name ?? '' };
	if (place === 'redirect') return { kind: 'connection', subject: redirect?.server ?? '' };
	if (place === 'desktop') return { kind: 'desktop', subject: app };
	return { kind: isWindowed ? 'desktop' : 'browser', subject: signInOrigin };
}

function canBeMarkedDone({ place, isWindowed, isTakenOver }: HandoffRegistration): boolean {
	return place === 'desktop' || (browserPlaceOf(place) !== null && (isWindowed || isTakenOver));
}

function conversationOf({ conversation }: HandoffRegistration): { conversation?: HandoffConversation } {
	return conversation ? { conversation } : {};
}

function browserPlaceOf(place: HandoffPlace): BrowserPlace | null {
	return place === 'company' || place === 'requester' ? place : null;
}

function readRegistration(offered: unknown): HandoffRegistration | null {
	const held = recordOf(offered);
	const handoffID = textOf(held.handoffID);
	const requesterEmail = textOf(held.requesterEmail).toLowerCase();
	const place = handoffPlaces.find((candidate) => candidate === held.place);
	const isTakenOver = held.isTakenOver === true;
	const signInOrigin = textOf(held.signInOrigin);
	const expiresAt = Date.parse(textOf(held.expiresAt));
	if (!handoffID || !requesterEmail || !place || !Number.isFinite(expiresAt)) return null;
	if ((place === 'company' || place === 'requester') && !signInOrigin) return null;
	const requirement = place === 'secret' ? readRequirement(held.requirement) : null;
	if (place === 'secret' && !requirement) return null;
	const redirect = place === 'redirect' ? readRedirect(held.redirect) : null;
	if (place === 'redirect' && !redirect) return null;
	const status = isTakenOver ? 'open' : 'waiting';
	const isWindowed = held.isWindowed === true;
	return { handoffID, requesterEmail, place, isTakenOver, step: textOf(held.step), app: textOf(held.app), signInOrigin, requirement, redirect, expiresAt, isWindowed, status };
}

function readRedirect(offered: unknown): RedirectRequirement | null {
	const held = recordOf(offered);
	const redirect = {
		plugin: textOf(held.plugin),
		server: textOf(held.server),
		host: textOf(held.host),
		scopes: textsOf(held.scopes),
		authorizationURL: textOf(held.authorizationURL)
	};
	return redirect.server && redirect.host && redirect.authorizationURL.startsWith('https://') ? redirect : null;
}

function readRequirement(offered: unknown): SecretRequirement | null {
	const held = recordOf(offered);
	const owner = textOf(held.owner);
	const requirement = {
		...(owner ? { owner } : {}),
		name: textOf(held.name),
		purpose: textOf(held.purpose),
		bindingKind: textOf(held.bindingKind),
		bindingTarget: textOf(held.bindingTarget),
		plainFields: textsOf(held.plainFields),
		secretFields: textsOf(held.secretFields)
	};
	const isNamed = requirement.name && requirement.purpose && requirement.bindingKind && requirement.bindingTarget;
	return isNamed && requirement.secretFields.length > 0 ? requirement : null;
}

function readKeptRegistration(offered: unknown): HandoffRegistration | null {
	const held = recordOf(offered);
	const statuses: HandoffStatus[] = ['waiting', 'open', 'done', 'abandoned', 'expired'];
	const status = statuses.find((candidate) => candidate === held.status);
	const registration = readRegistration({ ...held, ...recordOf(held.surface), expiresAt: new Date(Number(held.expiresAt)).toISOString() });
	if (!registration || !status) return null;
	const sessionID = textOf(held.sessionID);
	const conversation = readConversation(held.conversation);
	const code = textOf(held.code);
	return { ...registration, status, ...(sessionID ? { sessionID } : {}), ...(conversation ? { conversation } : {}), ...(code ? { code } : {}) };
}

function readConversation(offered: unknown): HandoffConversation | null {
	const held = recordOf(offered);
	const conversationID = textOf(held.conversationID);
	const threadID = textOf(held.threadID);
	return conversationID && threadID ? { conversationID, threadID, isDirect: held.isDirect === true } : null;
}

function textOf(offered: unknown): string {
	return typeof offered === 'string' ? offered.trim() : '';
}

function textsOf(offered: unknown): string[] {
	return Array.isArray(offered) ? offered.map(textOf).filter((text) => text !== '') : [];
}

function recordOf(offered: unknown): Record<string, unknown> {
	if (typeof offered !== 'object' || offered === null) return {};
	return Object.fromEntries(Object.entries(offered));
}
