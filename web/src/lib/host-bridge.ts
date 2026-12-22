import { gatewayURL, supabase } from '$lib/supabase';
import { supabaseMember } from '$lib/supabase-session';
import { companyEventOf, resumeAfterParameter, type CompanyEvent } from '$lib/company-event';
import { handoffEventOf, type HandoffEvent } from '$lib/browser-handoff/handoff-event';
import { screenEventOf, type ScreenEvent } from '$lib/browser-handoff/screen-event';
import {
	HostUnreachableError,
	ServerOfflineError,
	gatewayHoldMilliseconds,
	isServerOfflineAnswer,
	readyWithPresence,
	type Frame
} from '$lib/host-presence';
import { createRepeatedArrivalFilter } from '$lib/repeated-arrivals';
import { followLookingAway } from '$lib/looking-away';
import { relayResumed } from '$lib/messenger/relay-resumed';

export { HostUnreachableError, ServerOfflineError };

export type HostCall = {
	capability: string;
	body?: Record<string, unknown>;
};

export type HostAnswer = {
	status: number;
	body: unknown;
};

const answerAllowanceMilliseconds = 20_000;
const answerTimeoutMilliseconds = gatewayHoldMilliseconds + answerAllowanceMilliseconds;
const tokenProtocol = 'internkim.bearer.';
const firstRedialMilliseconds = 1_000;
const longestRedialMilliseconds = 30_000;
const pingFrame = '{"kind":"ping"}';
const keepaliveIntervalMilliseconds = 25_000;
const keepalivePongTimeoutMilliseconds = 10_000;

let joined: Promise<WebSocket> | undefined;
let activeSocket: WebSocket | undefined;
export type CompanyAppOwner = { accountID: string; companyID: string; accessToken: string };
let wireOwner: CompanyAppOwner | undefined;
let followsAuth = false;
let followsConnectivity = false;
let isServerConnected = false;
let hasServerLeft = false;
let isResting = false;
let isWireUnjudged = false;
let hasMissedEvents = false;
let resumePoint: { companyID: string; sequence: number } | undefined;
let companyAppDeliveries: ReadonlySet<string> = new Set();
let membersOnline: ReadonlySet<string> = new Set();
let redialsInARow = 0;
let redialTimer: ReturnType<typeof setTimeout> | undefined;
let keepaliveTimer: ReturnType<typeof setInterval> | undefined;
let awaitingPongTimer: ReturnType<typeof setTimeout> | undefined;
const waiting = new Map<string, (answer: HostAnswer | null) => void>();
const listeners = new Set<(event: CompanyEvent) => void>();
const handoffListeners = new Set<(event: HandoffEvent) => void>();
const screenListeners = new Set<(event: ScreenEvent) => void>();
const connectedListeners = new Set<() => void>();
const deliveriesListeners = new Set<() => void>();
const membersListeners = new Set<(online: ReadonlySet<string>) => void>();
const isRepeatedArrival = createRepeatedArrivalFilter(1_000);

function isAnyoneListening(): boolean {
	return (
		listeners.size > 0 || membersListeners.size > 0 || handoffListeners.size > 0 || screenListeners.size > 0 || connectedListeners.size > 0
	);
}

function isOnlyCatchingUpListening(): boolean {
	return handoffListeners.size === 0 && screenListeners.size === 0 && connectedListeners.size === 0;
}

export function redialDelayMilliseconds(attempt: number, random: () => number = Math.random): number {
	const base = Math.min(firstRedialMilliseconds * 2 ** Math.max(attempt - 1, 0), longestRedialMilliseconds);
	return Math.max(1, Math.round(Math.min(base * (0.5 + random()), longestRedialMilliseconds)));
}

async function currentSession(): Promise<{ access_token?: string; user?: { id?: string } } | null> {
	const { data } = await supabase().auth.getSession();
	return data.session;
}

async function companyWire(expectedOwner?: CompanyAppOwner): Promise<WebSocket> {
	followAuthChanges();
	followConnectivity();
	const session = await currentSession();
	if (!session?.access_token || !session.user?.id) throw new Error('sign in first');
	if (joined && wireOwner && wireOwner.accountID === session.user.id && wireOwner.accessToken === session.access_token) {
		if (expectedOwner && !sameOwner(wireOwner, expectedOwner)) throw new HostUnreachableError();
		return joined;
	}
	const { companyID } = await supabaseMember();
	if (!companyID) throw new Error('sign in first');
	const latest = await currentSession();
	if (latest?.user?.id !== session.user.id || latest.access_token !== session.access_token) {
		throw new HostUnreachableError();
	}
	const owner = { accountID: session.user.id, companyID, accessToken: session.access_token };
	if (expectedOwner && !sameOwner(owner, expectedOwner)) throw new HostUnreachableError();
	if (wireOwner && !sameOwner(wireOwner, owner)) {
		if (wireOwner.companyID !== owner.companyID) noteDeliveries([]);
		dropTheWire();
	}
	if (joined) return joined;
	wireOwner = owner;
	const attempt = openWire(owner);
	joined = attempt;
	attempt.catch(() => forgetWire(attempt));
	return attempt;
}

function sameOwner(first: CompanyAppOwner, second: CompanyAppOwner): boolean {
	return first.accountID === second.accountID && first.companyID === second.companyID && first.accessToken === second.accessToken;
}

function followAuthChanges(): void {
	if (followsAuth) return;
	followsAuth = true;
	supabase().auth.onAuthStateChange((_event, session) => {
		if (!wireOwner) return;
		if (session?.user.id !== wireOwner.accountID || session.access_token !== wireOwner.accessToken) dropTheWire();
	});
}

function followConnectivity(): void {
	if (followsConnectivity) return;
	followsConnectivity = true;
	const resume = () => {
		redialsInARow = 0;
		if (!joined) {
			if (!isAnyoneListening()) return;
			clearRedialTimer();
			void companyWire().catch(() => undefined);
			return;
		}
		if (activeSocket) sendKeepalivePing(activeSocket);
	};
	if (typeof document !== 'undefined') {
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') resume();
		});
	}
	if (typeof window !== 'undefined') {
		window.addEventListener('online', resume);
	}
	followLookingAway({ away: rest, back: wake });
}

function rest(): void {
	isResting = true;
	clearRedialTimer();
	restWhenIdle();
}

function restWhenIdle(): void {
	if (!isResting || !joined || waiting.size > 0 || !isOnlyCatchingUpListening()) return;
	closeTheWire();
}

function wake(): void {
	isResting = false;
	redialsInARow = 0;
	if (joined) {
		void joined.then(announceMissedEvents, () => undefined);
		return;
	}
	if (!isAnyoneListening()) return;
	clearRedialTimer();
	void companyWire().catch(() => undefined);
}

function announceMissedEvents(): void {
	if (isResting || !(hasMissedEvents || isWireUnjudged)) return;
	hasMissedEvents = false;
	isWireUnjudged = false;
	announceCompanyEvent(relayResumed);
}

function heardResumption(payload: Frame): void {
	if (typeof payload.sequence !== 'number' || !wireOwner) return;
	isWireUnjudged = false;
	if (payload.isGap === true) hasMissedEvents = true;
	resumePoint = { companyID: wireOwner.companyID, sequence: payload.sequence };
}

function noteSequence(sequence: unknown): void {
	if (typeof sequence !== 'number' || !resumePoint || resumePoint.companyID !== wireOwner?.companyID) return;
	resumePoint = { ...resumePoint, sequence: Math.max(resumePoint.sequence, sequence) };
}

function resumeQueryOf(owner: CompanyAppOwner): string {
	if (resumePoint?.companyID !== owner.companyID) return '';
	return `?${resumeAfterParameter}=${resumePoint.sequence}`;
}

function clearRedialTimer(): void {
	if (redialTimer === undefined) return;
	clearTimeout(redialTimer);
	redialTimer = undefined;
}

function clearAwaitingPong(): void {
	if (awaitingPongTimer === undefined) return;
	clearTimeout(awaitingPongTimer);
	awaitingPongTimer = undefined;
}

function stopKeepalive(): void {
	if (keepaliveTimer !== undefined) {
		clearInterval(keepaliveTimer);
		keepaliveTimer = undefined;
	}
	clearAwaitingPong();
}

function isSocketOpen(socket: WebSocket): boolean {
	return socket.readyState === undefined || socket.readyState === 1;
}

function sendKeepalivePing(socket: WebSocket): void {
	if (activeSocket !== socket || !isSocketOpen(socket)) return;
	try {
		socket.send(pingFrame);
	} catch {
		dropSocket(socket);
		return;
	}
	if (awaitingPongTimer !== undefined) return;
	awaitingPongTimer = setTimeout(() => {
		awaitingPongTimer = undefined;
		if (activeSocket === socket) dropSocket(socket);
	}, keepalivePongTimeoutMilliseconds);
}

function startKeepalive(socket: WebSocket): void {
	stopKeepalive();
	keepaliveTimer = setInterval(() => {
		if (activeSocket !== socket) {
			stopKeepalive();
			return;
		}
		if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
		sendKeepalivePing(socket);
	}, keepaliveIntervalMilliseconds);
}

function forgetWire(attempt: Promise<WebSocket>): void {
	if (joined !== attempt) return;
	dropTheWire();
}

function dropTheWire(): void {
	closeTheWire();
	if (isAnyoneListening() && !isResting) redialLater();
}

function closeTheWire(): void {
	const socket = activeSocket;
	if (socket) isWireUnjudged = true;
	activeSocket = undefined;
	joined = undefined;
	wireOwner = undefined;
	isServerConnected = false;
	stopKeepalive();
	for (const settle of waiting.values()) settle(null);
	waiting.clear();
	socket?.close();
}

function dropSocket(socket: WebSocket): void {
	if (activeSocket !== socket) return;
	dropTheWire();
}

function redialLater(): void {
	clearRedialTimer();
	redialsInARow += 1;
	const delay = redialDelayMilliseconds(redialsInARow);
	redialTimer = setTimeout(() => {
		redialTimer = undefined;
		if (joined || isResting || !isAnyoneListening()) return;
		void companyWire().catch(() => undefined);
	}, delay);
}

async function openWire(owner: CompanyAppOwner): Promise<WebSocket> {
	const address = gatewayURL();
	if (!address) throw new HostUnreachableError();

	const url = `${address.replace(/\/+$/, '')}/company/${encodeURIComponent(owner.companyID)}/client${resumeQueryOf(owner)}`;
	const socket = new WebSocket(url, [tokenProtocol + owner.accessToken]);
	activeSocket = socket;
	await readyWithPresence(socket, (payload) => {
		if (activeSocket === socket) receive(payload);
	}, () => dropSocket(socket));
	redialsInARow = 0;
	clearRedialTimer();
	if (activeSocket === socket) {
		startKeepalive(socket);
		announceMissedEvents();
	}
	return socket;
}

function receive(payload: Frame): void {
	clearAwaitingPong();
	if (payload.kind === 'pong') return;
	if (payload.kind === 'resumed') {
		heardResumption(payload);
		return;
	}
	if (payload.kind === 'members') {
		heardMembers(payload);
		return;
	}
	if (payload.kind === 'presence') {
		isServerConnected = payload.isServerConnected === true;
		if (!isServerConnected) {
			hasServerLeft = true;
			return;
		}
		noteDeliveries(payload.delivers);
		announceCompanyAppConnected();
		if (hasServerLeft) announceCompanyEvent(relayResumed);
		hasServerLeft = false;
		return;
	}
	if (payload.kind === 'deliver') {
		noteSequence(payload.sequence);
		const handoffEvent = handoffEventOf(payload.event);
		if (handoffEvent) {
			for (const listener of handoffListeners) listener(handoffEvent);
			return;
		}
		const screenEvent = screenEventOf(payload.event);
		if (screenEvent) {
			for (const listener of screenListeners) listener(screenEvent);
			return;
		}
		const event = companyEventOf(payload.event);
		if (event) announceCompanyEvent(event);
		return;
	}
	if (payload.kind !== 'result' || typeof payload.requestID !== 'string') return;
	waiting.get(payload.requestID)?.({
		status: typeof payload.status === 'number' ? payload.status : 500,
		body: payload.body
	});
	waiting.delete(payload.requestID);
}

export function onCompanyEvent(listener: (event: CompanyEvent) => void): () => void {
	listeners.add(listener);
	if (!isResting) void companyWire().catch(() => undefined);
	return () => {
		listeners.delete(listener);
	};
}

export function onHandoffEvent(listener: (event: HandoffEvent) => void): () => void {
	handoffListeners.add(listener);
	void companyWire().catch(() => undefined);
	return () => {
		handoffListeners.delete(listener);
	};
}

export function onScreenEvent(listener: (event: ScreenEvent) => void): () => void {
	screenListeners.add(listener);
	void companyWire().catch(() => undefined);
	return () => {
		screenListeners.delete(listener);
	};
}

export function announceCompanyEvent(event: CompanyEvent): void {
	if (isRepeatedArrival(event)) return;
	for (const listener of listeners) listener(event);
}

function stringsIn(offered: unknown): string[] {
	return Array.isArray(offered) ? offered.filter((entry): entry is string => typeof entry === 'string') : [];
}

function heardMembers(payload: Frame): void {
	const online = new Set(payload.isWhole === true ? [] : membersOnline);
	for (const memberID of stringsIn(payload.offline)) online.delete(memberID);
	for (const memberID of stringsIn(payload.online)) online.add(memberID);
	membersOnline = online;
	for (const listener of membersListeners) listener(online);
}

export function onMembersOnline(listener: (online: ReadonlySet<string>) => void): () => void {
	membersListeners.add(listener);
	listener(membersOnline);
	if (!isResting) void companyWire().catch(() => undefined);
	return () => {
		membersListeners.delete(listener);
	};
}

function noteDeliveries(offered: unknown): void {
	const delivers = new Set(stringsIn(offered));
	if (delivers.size === companyAppDeliveries.size && [...delivers].every((kind) => companyAppDeliveries.has(kind))) return;
	companyAppDeliveries = delivers;
	for (const listener of deliveriesListeners) listener();
}

export function doesCompanyAppDeliver(kind: string): boolean {
	return companyAppDeliveries.has(kind);
}

export function onCompanyAppDeliveries(listener: () => void): () => void {
	deliveriesListeners.add(listener);
	return () => {
		deliveriesListeners.delete(listener);
	};
}

function announceCompanyAppConnected(): void {
	for (const listener of connectedListeners) listener();
}

export function waitForCompanyApp(): Promise<void> {
	if (isServerConnected) return Promise.resolve();
	return new Promise<void>((resolve) => {
		const listener = (): void => {
			connectedListeners.delete(listener);
			resolve();
		};
		connectedListeners.add(listener);
		void companyWire().catch(() => undefined);
	});
}

export async function isCompanyAppRunning(): Promise<boolean> {
	await companyWire();
	return isServerConnected;
}

export async function callCompanyApp(call: HostCall, expectedOwner?: CompanyAppOwner): Promise<HostAnswer> {
	const wire = await companyWire(expectedOwner);
	if (wire !== activeSocket || (expectedOwner && (!wireOwner || !sameOwner(wireOwner, expectedOwner)))) throw new HostUnreachableError();
	const requestID = crypto.randomUUID();

	const answered = new Promise<HostAnswer | null>((resolve) => {
		const timer = setTimeout(() => {
			if (!waiting.delete(requestID)) return;
			resolve(null);
		}, answerTimeoutMilliseconds);
		waiting.set(requestID, (answer) => {
			clearTimeout(timer);
			resolve(answer);
		});
	});

	try {
		wire.send(JSON.stringify({ kind: 'call', requestID, capability: call.capability, body: call.body ?? {} }));
	} catch {
		waiting.get(requestID)?.(null);
		waiting.delete(requestID);
	}

	const answer = await answered;
	restWhenIdle();
	if (!answer) throw new HostUnreachableError();
	if (isServerOfflineAnswer(answer)) {
		isServerConnected = false;
		throw new ServerOfflineError();
	}
	return answer;
}
