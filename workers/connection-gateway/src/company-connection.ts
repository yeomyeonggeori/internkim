import { AskedCalls } from './asked-calls';
import { WorkQueue } from './work-queue';
import { hasHostGoneSilent } from './host-liveness';
import { HostArrivals, hostHoldMilliseconds, hostSeenRecentlyMilliseconds } from './host-arrivals';
import { KeptEvents, deliveryOf, isKeptEvent, type Replay } from './kept-events';
import { recordChangedEventKind, resumeAfterParameter } from '../../../web/src/lib/company-event';
import {
	CallLedger,
	WaitingCalls,
	callInFlightAnswer,
	callTimedOutStatus,
	decideCall,
	oneShotAnswerOf,
	parseClientCall,
	parseOneShotCall,
	parseServerMessage,
	routedCallOf,
	serverOfflineAnswer,
	tooManyWaitingCallsAnswer,
	type ClientCall,
	type RoutedCall,
	type ServerAnswer,
	type SettledCallDecision,
	type TimedCall
} from './routing';
import {
	clientTag,
	desktopTag,
	desktopTagOf,
	hostTag,
	memberTagOf,
	screenTagOf,
	socketAttachmentOf,
	streamTag,
	streamTagOf,
	workerTag,
	workerTagOf,
	type DesktopAttachment,
	type HostAttachment,
	type ScreenAttachment,
	type StreamAttachment
} from './socket-attachment';
import {
	binaryStreamFrame,
	bytesOfBinaryFrame,
	isBinaryFrameTooBig,
	isFrameTooBig,
	isStreamKind,
	parseStreamMessage,
	hostDeliversParameter,
	isProbeAnswer,
	pingFrame,
	pongFrame,
	probeFrame,
	sendableClose,
	streamClose,
	streamCloseCode,
	streamFrame,
	streamOpen,
	type StreamMessage
} from './host-protocol';

export const memberHeader = 'x-internkim-member';
export const streamHostHeader = 'x-internkim-stream-host';
export const streamAddressHeader = 'x-internkim-stream-address';
export const streamPathHeader = 'x-internkim-stream-path';
export const workerBoxHeader = 'x-internkim-worker-box';
export const desktopOwnerHeader = 'x-internkim-desktop-owner';
export const screenHeader = 'x-internkim-screen';
export const screenSideHeader = 'x-internkim-screen-side';
export const desktopRunsParameter = 'runs';
export const desktopAnswersProbesParameter = 'answersProbes';
export const desktopProgramCapability = 'agent-desktop';
export const workerCallsPerCompany = 64;
export const workerCallBoundMilliseconds = 120_000;
export const workHoldMilliseconds = 3_000;
export const busyDesktopHoldMilliseconds = 8_000;
export const desktopHeardLatelyMilliseconds = 30_000;
export const desktopProbeMilliseconds = 3_000;
export const noBoxTookTheWorkStatus = 503;
export const membersSettleMilliseconds = 1_000;

const bearerPrefix = 'Bearer ';
const serverKeyDigestStorageKey = 'serverKeyDigest';
const legacyServerKeyStorageKey = 'serverKey';
const serverSeenAtStorageKey = 'serverSeenAt';
const seenAtResolutionMilliseconds = 1_000;
const openReadyState = 1;
export const messengerCallsPerCompany = 256;
export const messengerCallBoundMilliseconds = 60_000;

export async function digestOf(value: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function digestsMatch(first: string, second: string): boolean {
	const encoder = new TextEncoder();
	const firstBytes = encoder.encode(first);
	const secondBytes = encoder.encode(second);
	if (firstBytes.byteLength !== secondBytes.byteLength) return false;
	return crypto.subtle.timingSafeEqual(firstBytes, secondBytes);
}

export function jsonResponse(document: unknown, status: number): Response {
	return new Response(JSON.stringify(document), {
		status,
		headers: { 'Content-Type': 'application/json' }
	});
}

type WorkerPool = {
	queue: WorkQueue;
	role: 'worker' | 'desktop';
	poolTag: string;
	tagOf: (key: string) => string;
};

export type DesktopAbsence = 'not_connected' | 'cannot_run' | 'busy';

type Presence = { kind: 'presence'; isServerConnected: boolean; serverSeenAt: number; delivers?: string[] };

export class CompanyConnectionObject {
	private readonly ledger = new CallLedger();
	private readonly askedCalls: AskedCalls;
	private readonly keptEvents: KeptEvents;
	private readonly waitingCalls = new WaitingCalls();
	private readonly messengerCalls = new WaitingCalls(messengerCallsPerCompany, messengerCallBoundMilliseconds);
	private readonly workerCalls = new WaitingCalls(workerCallsPerCompany, workerCallBoundMilliseconds);
	private readonly boxes: WorkerPool = { queue: new WorkQueue(), role: 'worker', poolTag: workerTag, tagOf: workerTagOf };
	private readonly desktops: WorkerPool = { queue: new WorkQueue(), role: 'desktop', poolTag: desktopTag, tagOf: desktopTagOf };
	private readonly hostArrivals = new HostArrivals(messengerCallsPerCompany);
	private readonly desktopProbes = new Map<string, { answered: Promise<boolean>; settle: (isListening: boolean) => void }>();
	private readonly memberChanges = { online: new Set<string>(), offline: new Set<string>() };
	private memberChangesTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(private readonly state: DurableObjectState) {
		this.askedCalls = new AskedCalls(state.storage.sql);
		this.keptEvents = new KeptEvents(state.storage.sql);
		for (const requestID of this.askedCalls.requestIDs()) this.ledger.markPending(requestID);
		this.rehydrateWorkerPools();
		state.setWebSocketAutoResponse(new WebSocketRequestResponsePair(pingFrame, pongFrame));
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname.endsWith('/server-key')) return this.keepServerKey(request);
		if (url.pathname.endsWith('/record-changed')) return this.announceRecordChanged(request);
		if (url.pathname.endsWith('/call')) return this.takeOneShotCall(request, this.waitingCalls);
		if (url.pathname.endsWith('/messenger-call')) return this.takeOneShotCall(request, this.messengerCalls);
		if (url.pathname.endsWith('/desktop-work')) return this.takeDesktopWork(request);
		if (url.pathname.endsWith('/work')) return this.takeWork(request);
		if (request.headers.get('Upgrade') !== 'websocket') {
			return jsonResponse({ error: 'this endpoint speaks websocket' }, 426);
		}
		if (url.pathname.endsWith('/host-session')) return this.acceptConnectedServer(request);
		if (url.pathname.endsWith('/worker-session')) return this.acceptWorker(request);
		if (url.pathname.endsWith('/desktop-session')) return this.acceptDesktop(request);
		if (url.pathname.endsWith('/screen-session')) return this.acceptScreen(request);
		if (url.pathname.endsWith('/stream-session')) return this.acceptStream(request);
		if (url.pathname.endsWith('/server')) return this.acceptServer(request);
		return this.acceptClient(request);
	}

	async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
		const attachment = socketAttachmentOf(socket);
		if (attachment?.role === 'host') return this.onServerMessage(socket, attachment, message);
		if (attachment?.role === 'client') return this.onClientMessage(attachment.memberID, socket, message);
		if (attachment?.role === 'screen') return this.otherSidesOf(socket, attachment).forEach((other) => other.send(message));
		if (attachment?.role === 'stream') return this.onAppFrame(socket, attachment, message);
		if (attachment?.role === 'worker') return this.onWorkerMessage(this.boxes, attachment.boxKey, message);
		if (attachment?.role === 'desktop') return this.onWorkerMessage(this.desktops, attachment.ownerEmail, message);
	}

	async webSocketClose(socket: WebSocket, code: number, reason: string): Promise<void> {
		this.closeQuietly(socket, code, reason);
		const attachment = socketAttachmentOf(socket);
		if (attachment?.role === 'host') return this.onServerClose(socket, attachment);
		if (attachment?.role === 'client') this.noteMemberLeft(attachment.memberID, socket);
		if (attachment?.role === 'screen') this.otherSidesOf(socket, attachment).forEach((other) => this.closeQuietly(other, code, reason));
		if (attachment?.role === 'stream') this.onAppClose(attachment, code, reason);
		if (attachment?.role === 'worker') this.forgetWorker(this.boxes, socket, attachment.boxKey);
		if (attachment?.role === 'desktop') this.forgetWorker(this.desktops, socket, attachment.ownerEmail);
	}

	webSocketError(socket: WebSocket): Promise<void> {
		return this.webSocketClose(socket, streamCloseCode.relayFailed, 'the connection failed');
	}

	private async keepServerKey(request: Request): Promise<Response> {
		const { serverKey } = (await request.json()) as { serverKey?: string };
		if (typeof serverKey !== 'string' || serverKey.trim() === '') {
			return jsonResponse({ error: 'a server key is required' }, 400);
		}
		await this.state.storage.put(serverKeyDigestStorageKey, await digestOf(serverKey));
		await this.state.storage.delete(legacyServerKeyStorageKey);
		return jsonResponse({ status: 'ok' }, 200);
	}

	private async takeOneShotCall(request: Request, waitingCalls: WaitingCalls): Promise<Response> {
		const call = parseOneShotCall(await readJSONBody(request));
		if (!call) return jsonResponse({ error: 'a request identifier and a capability are required' }, 400);
		return this.carryOneShotCall(call, waitingCalls);
	}

	private async carryOneShotCall(call: TimedCall, waitingCalls: WaitingCalls): Promise<Response> {
		if (waitingCalls.isFull) return answerResponse(tooManyWaitingCallsAnswer(call.requestID));
		const decision = await this.decideOnceAHostConnects(call);
		if (decision.action === 'answer') return answerResponse(decision.answer);
		if (decision.action === 'ignore') return answerResponse(callInFlightAnswer(call.requestID));
		if (waitingCalls.isFull) return answerResponse(tooManyWaitingCallsAnswer(call.requestID));

		const waited = waitingCalls.waitFor(call.requestID, call.timeoutSecond);
		this.forward(decision.routed);
		const answer = await waited;
		if (answer.status === callTimedOutStatus) this.ledger.forgetPending(call.requestID);
		return answerResponse(answer);
	}

	private async acceptServer(request: Request): Promise<Response> {
		const offered = request.headers.get('Authorization') ?? '';
		if (!(await this.isTheServerKey(offered))) {
			return jsonResponse({ error: 'this connection is not the company server' }, 401);
		}
		return this.acceptConnectedServer(request);
	}

	private async isTheServerKey(authorization: string): Promise<boolean> {
		if (!authorization.startsWith(bearerPrefix)) return false;
		const offeredDigest = await digestOf(authorization.slice(bearerPrefix.length));
		const keptDigest = await this.state.storage.get<string>(serverKeyDigestStorageKey);
		if (keptDigest) return digestsMatch(offeredDigest, keptDigest);
		return this.upgradeLegacyServerKey(offeredDigest);
	}

	private async upgradeLegacyServerKey(offeredDigest: string): Promise<boolean> {
		const legacyKey = await this.state.storage.get<string>(legacyServerKeyStorageKey);
		if (!legacyKey) return false;
		if (!digestsMatch(offeredDigest, await digestOf(legacyKey))) return false;
		await this.state.storage.put(serverKeyDigestStorageKey, offeredDigest);
		await this.state.storage.delete(legacyServerKeyStorageKey);
		return true;
	}

	private async acceptConnectedServer(request: Request): Promise<Response> {
		this.retireCurrentHost('another server connected');
		const { client, server } = newSocketPair();
		this.state.acceptWebSocket(server, [hostTag]);
		const delivers = capabilitiesListedIn(new URL(request.url).searchParams.get(hostDeliversParameter));
		server.serializeAttachment({ role: 'host', seenAt: Date.now(), isRetired: false, delivers } satisfies HostAttachment);
		this.deliver(JSON.stringify(await this.presence()));
		this.hostArrivals.announce();
		return new Response(null, { status: 101, webSocket: client });
	}

	private acceptWorker(request: Request): Response {
		const boxKey = request.headers.get(workerBoxHeader);
		if (!boxKey) return jsonResponse({ error: 'a worker names its box' }, 400);
		const server = this.replaceWorker(this.boxes, boxKey, 'the same box connected again');
		server.accepted.serializeAttachment({ role: 'worker', boxKey });
		return new Response(null, { status: 101, webSocket: server.offered });
	}

	private acceptDesktop(request: Request): Response {
		const ownerEmail = request.headers.get(desktopOwnerHeader);
		if (!ownerEmail) return jsonResponse({ error: 'a desktop names the person it belongs to' }, 400);
		const server = this.replaceWorker(this.desktops, ownerEmail, 'the same person opened another desktop');
		const announced = new URL(request.url).searchParams;
		const runs = capabilitiesListedIn(announced.get(desktopRunsParameter));
		const answersProbes = announced.has(desktopAnswersProbesParameter);
		server.accepted.serializeAttachment({ role: 'desktop', ownerEmail, runs, answersProbes } satisfies DesktopAttachment);
		const spoken = request.headers.get('Sec-WebSocket-Protocol')?.split(',')[0]?.trim();
		return new Response(null, {
			status: 101,
			webSocket: server.offered,
			headers: spoken ? { 'Sec-WebSocket-Protocol': spoken } : undefined
		});
	}

	private replaceWorker(pool: WorkerPool, key: string, reason: string): { accepted: WebSocket; offered: WebSocket } {
		for (const earlier of this.state.getWebSockets(pool.tagOf(key))) {
			this.closeQuietly(earlier, streamCloseCode.normal, reason);
		}
		const { client, server } = newSocketPair();
		this.state.acceptWebSocket(server, [pool.poolTag, pool.tagOf(key)]);
		return { accepted: server, offered: client };
	}

	private forgetWorker(pool: WorkerPool, closed: WebSocket, key: string): void {
		const isReplaced = this.openSockets(pool.tagOf(key)).some((socket) => socket !== closed);
		if (isReplaced) return;
		for (const stranded of pool.queue.forget(key)) {
			this.workerCalls.settle(noBoxTookTheWork(stranded.requestID, 'the box went away before it took the work', 'not_connected'));
		}
	}

	private async takeWork(request: Request): Promise<Response> {
		const call = parseWork(await readJSONBody(request));
		if (!call) return jsonResponse({ error: 'work names a request identifier, whose it is and what to do, and no desktop' }, 400);
		if (this.workerCalls.isFull) return answerResponse(tooManyWaitingCallsAnswer(call.requestID));
		const waited = this.workerCalls.waitFor(call.requestID);
		if (!this.dispatch(this.boxes, call)) this.letGoIfNoBoxTakesIt(this.boxes, call.requestID, workHoldMilliseconds);
		const answer = await waited;
		if (answer.status === callTimedOutStatus) this.boxes.queue.withdraw(call.requestID);
		return answerResponse(answer);
	}

	private async takeDesktopWork(request: Request): Promise<Response> {
		const call = parseDesktopWork(await readJSONBody(request));
		if (!call) return jsonResponse({ error: 'desktop work names a request identifier, the person whose desktop it is for and what to do' }, 400);
		if (this.workerCalls.isFull) return answerResponse(tooManyWaitingCallsAnswer(call.requestID));
		await this.letGoOfADeadDesktopOf(call.onlyBoxKey);
		const desktops = this.openSockets(desktopTagOf(call.onlyBoxKey));
		if (desktops.length === 0) {
			return answerResponse(noBoxTookTheWork(call.requestID, 'this person has no desktop connected', 'not_connected'));
		}
		if (!desktops.some((desktop) => canRun(desktop, call.needs ?? desktopProgramCapability))) {
			return answerResponse(noBoxTookTheWork(call.requestID, 'this person has no desktop that can run this', 'cannot_run'));
		}
		const waited = this.workerCalls.waitFor(call.requestID);
		if (call.isAside) {
			this.sendWork(this.desktops, call.onlyBoxKey, call);
		} else if (!this.dispatch(this.desktops, call)) {
			const isKnown = this.desktops.queue.hasKnownBox(call.onlyBoxKey);
			this.letGoIfNoBoxTakesIt(this.desktops, call.requestID, isKnown ? busyDesktopHoldMilliseconds : workHoldMilliseconds);
		}
		return answerResponse(await waited);
	}

	// A socket closed here stays among the accepted ones until its peer answers the close, which a sleeping computer never does.
	private openSockets(tag: string): WebSocket[] {
		return this.state.getWebSockets(tag).filter((socket) => socket.readyState === openReadyState);
	}

	private async letGoOfADeadDesktopOf(ownerEmail: string): Promise<void> {
		const [desktop] = this.openSockets(desktopTagOf(ownerEmail));
		if (!desktop || (await this.isListening(desktop, ownerEmail))) return;
		this.closeQuietly(desktop, streamCloseCode.normal, 'this desktop did not answer');
		this.forgetWorker(this.desktops, desktop, ownerEmail);
	}

	private isListening(desktop: WebSocket, ownerEmail: string): Promise<boolean> {
		const attachment = socketAttachmentOf(desktop);
		if (attachment?.role !== 'desktop' || !attachment.answersProbes) return Promise.resolve(true);
		const heardAt = this.state.getWebSocketAutoResponseTimestamp(desktop)?.getTime() ?? 0;
		if (Date.now() - heardAt < desktopHeardLatelyMilliseconds) return Promise.resolve(true);
		return this.desktopProbes.get(ownerEmail)?.answered ?? this.probe(desktop, ownerEmail);
	}

	private probe(desktop: WebSocket, ownerEmail: string): Promise<boolean> {
		const { promise: answered, resolve } = Promise.withResolvers<boolean>();
		const settle = (isListening: boolean) => {
			clearTimeout(bound);
			this.desktopProbes.delete(ownerEmail);
			resolve(isListening);
		};
		const bound = setTimeout(() => settle(false), desktopProbeMilliseconds);
		this.desktopProbes.set(ownerEmail, { answered, settle });
		sendIgnoringFailure(desktop, probeFrame);
		return answered;
	}

	private dispatch(pool: WorkerPool, call: Work): boolean {
		this.rebuildWorkerSlotsIfEmpty(pool);
		const dispatched = pool.queue.post({ ...call, deadline: Date.now() + workHoldMilliseconds });
		if (dispatched) {
			this.rememberWorkerFree(pool, dispatched.boxKey, pool.queue.freeOf(dispatched.boxKey));
			this.sendWork(pool, dispatched.boxKey, call);
		}
		return dispatched !== null;
	}

	private rehydrateWorkerPools(): void {
		this.rebuildWorkerSlotsIfEmpty(this.boxes);
		this.rebuildWorkerSlotsIfEmpty(this.desktops);
	}

	private rebuildWorkerSlotsIfEmpty(pool: WorkerPool): void {
		if (pool.queue.knownBoxCount > 0) return;
		for (const socket of this.openSockets(pool.poolTag)) {
			const attachment = socketAttachmentOf(socket);
			if (!attachment || attachment.role !== pool.role || attachment.free === undefined) continue;
			const key = attachment.role === 'worker' ? attachment.boxKey : attachment.ownerEmail;
			pool.queue.setFree(key, attachment.free);
		}
	}

	private rememberWorkerFree(pool: WorkerPool, key: string, free: number): void {
		const worker = this.openSockets(pool.tagOf(key))[0];
		const attachment = worker ? socketAttachmentOf(worker) : null;
		if (!worker || !attachment || attachment.role !== pool.role) return;
		worker.serializeAttachment({ ...attachment, free: Math.max(0, Math.floor(free)) });
	}

	private letGoIfNoBoxTakesIt(pool: WorkerPool, requestID: string, holdMilliseconds: number): void {
		setTimeout(() => {
			if (!pool.queue.withdraw(requestID)) return;
			this.workerCalls.settle(noBoxTookTheWork(requestID, 'no box had room for this work', 'busy'));
		}, holdMilliseconds);
	}

	private sendWork(pool: WorkerPool, boxKey: string, { requestID, needs, isAside, work }: Work & { isAside?: boolean }): void {
		if (this.isSentTo(pool, boxKey, JSON.stringify({ kind: 'work', requestID, ...(needs ? { needs } : {}), ...(isAside ? { isAside } : {}), work }))) return;
		this.workerCalls.settle(noBoxTookTheWork(requestID, 'the box went away before it took the work', 'not_connected'));
	}

	private isSentTo(pool: WorkerPool, boxKey: string, document: string): boolean {
		const worker = this.openSockets(pool.tagOf(boxKey))[0];
		if (!worker) return false;
		try {
			worker.send(document);
			return true;
		} catch {
			return false;
		}
	}

	private onWorkerMessage(pool: WorkerPool, boxKey: string, message: string | ArrayBuffer): void {
		const payload = readJSON(message);
		const free = freeSlotsOf(payload);
		if (free !== null) {
			const dispatched = pool.queue.setFree(boxKey, free);
			this.rememberWorkerFree(pool, boxKey, pool.queue.freeOf(boxKey));
			for (const item of dispatched) {
				if (item.boxKey !== boxKey) this.rememberWorkerFree(pool, item.boxKey, pool.queue.freeOf(item.boxKey));
				this.sendWork(pool, item.boxKey, item.item);
			}
			return;
		}
		if (isProbeAnswer(payload)) {
			this.desktopProbes.get(boxKey)?.settle(true);
			return;
		}
		const parsed = parseServerMessage(payload);
		if (parsed?.kind === 'result') this.workerCalls.settle(parsed);
	}

	private async acceptClient(request: Request): Promise<Response> {
		const memberID = request.headers.get(memberHeader);
		if (!memberID) return jsonResponse({ error: 'this connection names no member' }, 401);
		const { client, server } = newSocketPair();
		this.state.acceptWebSocket(server, [clientTag, memberTagOf(memberID)]);
		server.serializeAttachment({ role: 'client', memberID });
		this.resume(server, this.replayFor(memberID, resumedAfterOf(request)));
		this.noteMemberCame(memberID, server);
		server.send(JSON.stringify({ kind: 'members', online: this.onlineMemberIDs(), isWhole: true }));
		server.send(JSON.stringify(await this.presence()));
		const spoken = request.headers.get('Sec-WebSocket-Protocol')?.split(',')[0]?.trim();
		return new Response(null, {
			status: 101,
			webSocket: client,
			headers: spoken ? { 'Sec-WebSocket-Protocol': spoken } : undefined
		});
	}

	private acceptScreen(request: Request): Response {
		const screenID = request.headers.get(screenHeader) ?? '';
		const side = request.headers.get(screenSideHeader) === 'watcher' ? 'watcher' : 'shown';
		const joined = this.state.getWebSockets(screenTagOf(screenID)).map((socket) => socketAttachmentOf(socket));
		const isJoined = (wanted: ScreenAttachment['side']) => joined.some((attachment) => attachment?.role === 'screen' && attachment.side === wanted);
		if (screenID === '' || isJoined(side) || (side === 'shown' && !isJoined('watcher'))) {
			return jsonResponse({ error: 'nobody is waiting to watch this screen' }, 404);
		}
		const { client, server } = newSocketPair();
		this.state.acceptWebSocket(server, [screenTagOf(screenID)]);
		server.serializeAttachment({ role: 'screen', screenID, side } satisfies ScreenAttachment);
		return new Response(null, { status: 101, webSocket: client });
	}

	private otherSidesOf(socket: WebSocket, attachment: ScreenAttachment): WebSocket[] {
		return this.state.getWebSockets(screenTagOf(attachment.screenID)).filter((other) => other !== socket);
	}

	private async acceptStream(request: Request): Promise<Response> {
		const publicHost = request.headers.get(streamHostHeader) ?? '';
		if (!publicHost) return jsonResponse({ error: 'a stream names the host it was dialled on' }, 400);
		const host = await this.hostWithinTheHold();
		if (!host) return jsonResponse({ error: 'the company computer is not connected' }, 503);
		const streamID = crypto.randomUUID();
		const { client, server } = newSocketPair();
		this.state.acceptWebSocket(server, [streamTag, streamTagOf(streamID)]);
		server.serializeAttachment({ role: 'stream', streamID, isClosing: false } satisfies StreamAttachment);
		const forwardedFor = request.headers.get(streamAddressHeader) ?? undefined;
		const path = request.headers.get(streamPathHeader) ?? '/';
		host.send(streamOpen({ streamID, host: publicHost, path, forwardedFor }));
		return new Response(null, { status: 101, webSocket: client });
	}

	private async onClientMessage(memberID: string, socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
		const call = parseClientCall(readJSON(message));
		if (!call) return;
		const decision = await this.decideOnceAHostConnects(call, memberID);
		if (decision.action === 'ignore') return;
		if (decision.action === 'answer') {
			sendIgnoringFailure(socket, JSON.stringify(decision.answer));
			return;
		}
		this.forward(decision.routed, memberID);
	}

	private async decideOnceAHostConnects(call: ClientCall, memberID?: string): Promise<SettledCallDecision> {
		const decision = decideCall(call, memberID, this.ledger, this.currentHost() !== null);
		if (decision.action !== 'hold') return decision;
		this.ledger.markPending(call.requestID);
		const host = await this.hostWithinTheHold();
		this.ledger.forgetPending(call.requestID);
		if (!host) return { action: 'answer', answer: serverOfflineAnswer(call.requestID) };
		return { action: 'forward', routed: routedCallOf(call, memberID) };
	}

	private async hostWithinTheHold(): Promise<WebSocket | null> {
		const host = this.currentHost();
		if (host) return host;
		if (this.hostArrivals.isFull || !(await this.wasAHostSeenRecently())) return null;
		await this.hostArrivals.whenOneConnects(hostHoldMilliseconds);
		return this.currentHost();
	}

	private async wasAHostSeenRecently(): Promise<boolean> {
		const seenAt = (await this.state.storage.get<number>(serverSeenAtStorageKey)) ?? 0;
		return Date.now() - seenAt < hostSeenRecentlyMilliseconds;
	}

	private forward(routed: RoutedCall, memberID?: string): void {
		this.ledger.markPending(routed.requestID);
		if (memberID) this.askedCalls.remember(routed.requestID, memberID);
		try {
			this.currentHost()?.send(JSON.stringify(routed));
		} catch {
			this.ledger.forgetPending(routed.requestID);
			this.askedCalls.forget(routed.requestID);
		}
	}

	private onServerMessage(socket: WebSocket, attachment: HostAttachment, message: string | ArrayBuffer): void {
		if (attachment.isRetired) return;
		this.noteServerSeen(socket, attachment);
		if (message instanceof ArrayBuffer) return;
		const payload = readJSON(message);
		if (isStreamKind(recordKindOf(payload))) {
			const streamMessage = parseStreamMessage(payload);
			if (streamMessage) this.onHostStreamMessage(socket, streamMessage);
			return;
		}
		const parsed = parseServerMessage(payload);
		if (!parsed) return;
		if (parsed.kind === 'result') {
			this.answer(parsed);
			return;
		}
		this.deliverEvent(parsed.event, parsed.audienceMemberIDs);
	}

	private deliverEvent(event: unknown, audienceMemberIDs?: string[]): void {
		const eventJSON = JSON.stringify(event);
		const sequence = isKeptEvent(event) ? this.keptEvents.keep(eventJSON, audienceMemberIDs) : undefined;
		this.deliver(deliveryOf(eventJSON, sequence), audienceMemberIDs);
	}

	private async announceRecordChanged(request: Request): Promise<Response> {
		const subjects = changedSubjectsOf(await readJSONBody(request));
		if (!subjects) return jsonResponse({ error: 'a change names what in the record changed' }, 400);
		this.deliverEvent({ kind: recordChangedEventKind, subjects });
		return jsonResponse({ status: 'ok' }, 200);
	}

	private onlineMemberIDs(): string[] {
		const memberIDs = new Set<string>();
		for (const socket of this.openSockets(clientTag)) {
			const attachment = socketAttachmentOf(socket);
			if (attachment?.role === 'client') memberIDs.add(attachment.memberID);
		}
		return [...memberIDs];
	}

	private hasOtherSocket(memberID: string, socket: WebSocket): boolean {
		return this.openSockets(memberTagOf(memberID)).some((other) => other !== socket);
	}

	private noteMemberCame(memberID: string, socket: WebSocket): void {
		if (!this.hasOtherSocket(memberID, socket)) this.announceMember(memberID, this.memberChanges.online, this.memberChanges.offline);
	}

	private noteMemberLeft(memberID: string, socket: WebSocket): void {
		if (!this.hasOtherSocket(memberID, socket)) this.announceMember(memberID, this.memberChanges.offline, this.memberChanges.online);
	}

	private announceMember(memberID: string, joining: Set<string>, leaving: Set<string>): void {
		leaving.delete(memberID);
		joining.add(memberID);
		this.memberChangesTimer ??= setTimeout(() => this.sendMemberChanges(), membersSettleMilliseconds);
	}

	private sendMemberChanges(): void {
		this.memberChangesTimer = undefined;
		const { online, offline } = this.memberChanges;
		const document = JSON.stringify({ kind: 'members', online: [...online], offline: [...offline] });
		online.clear();
		offline.clear();
		this.deliver(document);
	}

	private replayFor(memberID: string, after: number | null): Replay {
		if (after === null) return { sequence: this.keptEvents.latest(), isGap: false, documents: [] };
		return this.keptEvents.replayAfter(after, memberID);
	}

	private resume(socket: WebSocket, replay: Replay): void {
		for (const document of replay.documents) sendIgnoringFailure(socket, document);
		sendIgnoringFailure(socket, JSON.stringify({ kind: 'resumed', sequence: replay.sequence, isGap: replay.isGap }));
	}

	private onHostStreamMessage(host: WebSocket, message: StreamMessage): void {
		const app = this.streamSocket(message.streamID);
		if (!app) {
			if (message.kind !== 'stream.close') host.send(streamClose(message.streamID, streamCloseCode.normal, 'the app has gone'));
			return;
		}
		if (message.kind === 'stream.frame') {
			this.sendToApp(app, message.isBinary ? bytesOfBinaryFrame(message) : message.data);
			return;
		}
		if (message.kind === 'stream.close') this.closeApp(app, message.code, message.reason);
	}

	private sendToApp(app: WebSocket, data: string | Uint8Array<ArrayBuffer>): void {
		try {
			app.send(data);
		} catch {
			this.closeApp(app, streamCloseCode.relayFailed, 'the app connection failed');
		}
	}

	private onAppFrame(app: WebSocket, attachment: StreamAttachment, message: string | ArrayBuffer): void {
		if (attachment.isClosing) return;
		if (typeof message === 'string' ? isFrameTooBig(message) : isBinaryFrameTooBig(message)) {
			this.refuseAppFrame(app, attachment, streamCloseCode.frameTooBig, 'a frame may carry at most 512 KiB');
			return;
		}
		const host = this.currentHost();
		if (!host) {
			this.closeApp(app, streamCloseCode.hostGone, 'the company computer went away');
			return;
		}
		const streamID = attachment.streamID;
		host.send(typeof message === 'string' ? streamFrame(streamID, message) : binaryStreamFrame(streamID, new Uint8Array(message)));
	}

	private refuseAppFrame(app: WebSocket, attachment: StreamAttachment, code: number, reason: string): void {
		this.closeApp(app, code, reason);
		this.currentHost()?.send(streamClose(attachment.streamID, code, reason));
	}

	private onAppClose(attachment: StreamAttachment, code: number, reason: string): void {
		if (attachment.isClosing) return;
		this.currentHost()?.send(streamClose(attachment.streamID, code, reason));
	}

	private closeApp(app: WebSocket, code: number, reason: string): void {
		const attachment = socketAttachmentOf(app);
		if (attachment?.role === 'stream') app.serializeAttachment({ ...attachment, isClosing: true });
		this.closeQuietly(app, code, reason);
	}

	private closeEveryStream(code: number, reason: string): void {
		for (const app of this.state.getWebSockets(streamTag)) this.closeApp(app, code, reason);
	}

	private streamSocket(streamID: string): WebSocket | null {
		return this.state.getWebSockets(streamTagOf(streamID))[0] ?? null;
	}

	private answer(answer: ServerAnswer): void {
		if (this.messengerCalls.settle(answer)) {
			this.ledger.forgetPending(answer.requestID);
			return;
		}
		this.ledger.recordAnswer(answer);
		if (this.waitingCalls.settle(answer)) return;
		const memberID = this.askedCalls.take(answer.requestID);
		if (!memberID) return;
		this.sendTo(memberID, JSON.stringify(answer));
	}

	private deliver(document: string, audienceMemberIDs?: string[]): void {
		if (!audienceMemberIDs) {
			for (const socket of this.state.getWebSockets(clientTag)) sendIgnoringFailure(socket, document);
			return;
		}
		for (const memberID of audienceMemberIDs) this.sendTo(memberID, document);
	}

	private sendTo(memberID: string, document: string): void {
		for (const socket of this.state.getWebSockets(memberTagOf(memberID))) sendIgnoringFailure(socket, document);
	}

	private async onServerClose(socket: WebSocket, attachment: HostAttachment): Promise<void> {
		if (attachment.isRetired) return;
		this.retireHost(socket, attachment, 'the company computer went away');
		await this.announceHostGone(this.seenAtOf(socket, attachment));
	}

	private retireSilentHost(socket: WebSocket, attachment: HostAttachment): void {
		const reason = 'the company computer stopped answering';
		const seenAt = this.seenAtOf(socket, attachment);
		this.retireHost(socket, attachment, reason);
		this.closeQuietly(socket, streamCloseCode.hostGone, reason);
		void this.announceHostGone(seenAt);
	}

	private retireHost(socket: WebSocket, attachment: HostAttachment, reason: string): void {
		socket.serializeAttachment({ ...attachment, isRetired: true });
		this.closeEveryStream(streamCloseCode.hostGone, reason);
	}

	private async announceHostGone(seenAt: number): Promise<void> {
		await this.state.storage.put(serverSeenAtStorageKey, seenAt);
		this.deliver(JSON.stringify(await this.presence()));
	}

	private retireCurrentHost(reason: string): void {
		const current = this.currentHost();
		if (!current) return;
		const attachment = socketAttachmentOf(current);
		if (attachment?.role === 'host') current.serializeAttachment({ ...attachment, isRetired: true });
		this.closeEveryStream(streamCloseCode.hostGone, reason);
		this.closeQuietly(current, streamCloseCode.hostGone, reason);
	}

	private currentHost(): WebSocket | null {
		for (const socket of this.state.getWebSockets(hostTag)) {
			const attachment = socketAttachmentOf(socket);
			if (attachment?.role !== 'host' || attachment.isRetired) continue;
			if (!hasHostGoneSilent(this.seenAtOf(socket, attachment), Date.now())) return socket;
			this.retireSilentHost(socket, attachment);
		}
		return null;
	}

	private noteServerSeen(socket: WebSocket, attachment: HostAttachment): void {
		const now = Date.now();
		if (now - attachment.seenAt < seenAtResolutionMilliseconds) return;
		socket.serializeAttachment({ ...attachment, seenAt: now });
	}

	private seenAtOf(socket: WebSocket, attachment: HostAttachment): number {
		const ponged = this.state.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0;
		return Math.max(attachment.seenAt, ponged);
	}

	private async presence(): Promise<Presence> {
		const host = this.currentHost();
		const attachment = host ? socketAttachmentOf(host) : null;
		if (host && attachment?.role === 'host') {
			return { kind: 'presence', isServerConnected: true, serverSeenAt: this.seenAtOf(host, attachment), delivers: attachment.delivers };
		}
		const lastSeen = (await this.state.storage.get<number>(serverSeenAtStorageKey)) ?? 0;
		return { kind: 'presence', isServerConnected: false, serverSeenAt: lastSeen };
	}

	private closeQuietly(socket: WebSocket, code: number, reason: string): void {
		const sendable = sendableClose(code, reason);
		try {
			socket.close(sendable.code, sendable.reason);
		} catch {
			return;
		}
	}
}

function sendIgnoringFailure(socket: WebSocket, document: string): void {
	try {
		socket.send(document);
	} catch {
		return;
	}
}

function changedSubjectsOf(payload: unknown): string[] | null {
	if (typeof payload !== 'object' || payload === null || !('subjects' in payload) || !Array.isArray(payload.subjects)) return null;
	const subjects = payload.subjects.filter((subject): subject is string => typeof subject === 'string' && subject !== '');
	return subjects.length > 0 && subjects.length === payload.subjects.length ? subjects : null;
}

function resumedAfterOf(request: Request): number | null {
	const offered = new URL(request.url).searchParams.get(resumeAfterParameter);
	if (offered === null) return null;
	const after = Number(offered);
	return Number.isSafeInteger(after) && after >= 0 ? after : -1;
}

function newSocketPair(): { client: WebSocket; server: WebSocket } {
	const pair = new WebSocketPair();
	return { client: pair[0], server: pair[1] };
}

async function readJSONBody(request: Request): Promise<unknown> {
	try {
		return await request.json();
	} catch {
		return null;
	}
}

type Work = { requestID: string; affinityKey: string; onlyBoxKey?: string; needs?: string; work: unknown };

type DesktopWork = Work & { onlyBoxKey: string; isAside: boolean };

function noBoxTookTheWork(requestID: string, error: string, reason: DesktopAbsence): ServerAnswer {
	return { kind: 'result', requestID, status: noBoxTookTheWorkStatus, body: { error, reason } };
}

function parseWork(payload: unknown): Work | null {
	if (typeof payload !== 'object' || payload === null) return null;
	const record: Record<string, unknown> = { ...payload };
	const { requestID, affinityKey, desktopOwner, work } = record;
	if (typeof requestID !== 'string' || requestID === '') return null;
	if (typeof affinityKey !== 'string' || affinityKey === '') return null;
	if (typeof work !== 'object' || work === null) return null;
	if (desktopOwner !== undefined) return null;
	return { requestID, affinityKey, work };
}

function parseDesktopWork(payload: unknown): DesktopWork | null {
	if (typeof payload !== 'object' || payload === null) return null;
	const record: Record<string, unknown> = { ...payload };
	const { requestID, desktopOwner, needs, isAside, work } = record;
	if (typeof requestID !== 'string' || requestID === '') return null;
	if (typeof work !== 'object' || work === null) return null;
	if (needs !== undefined && (typeof needs !== 'string' || needs === '')) return null;
	const owner = typeof desktopOwner === 'string' ? desktopOwner.trim().toLowerCase() : '';
	if (owner === '') return null;
	return { requestID, affinityKey: owner, onlyBoxKey: owner, isAside: isAside === true, ...(needs ? { needs } : {}), work };
}

function canRun(desktop: WebSocket, needs: string): boolean {
	const attachment = socketAttachmentOf(desktop);
	if (attachment?.role !== 'desktop') return false;
	if (attachment.runs.length === 0) return needs === desktopProgramCapability;
	return attachment.runs.includes(needs);
}

function capabilitiesListedIn(announced: string | null): string[] {
	return (announced ?? '').split(',').map((capability) => capability.trim()).filter((capability) => capability !== '');
}

function freeSlotsOf(payload: unknown): number | null {
	if (typeof payload !== 'object' || payload === null) return null;
	const record: Record<string, unknown> = { ...payload };
	const { kind, free } = record;
	if (kind !== 'ready' || typeof free !== 'number' || !Number.isFinite(free)) return null;
	return free;
}

function answerResponse(answer: ServerAnswer): Response {
	return jsonResponse(oneShotAnswerOf(answer), 200);
}

function recordKindOf(payload: unknown): unknown {
	if (typeof payload !== 'object' || payload === null) return undefined;
	return 'kind' in payload ? payload.kind : undefined;
}

function readJSON(data: unknown): unknown {
	if (typeof data !== 'string') return null;
	try {
		return JSON.parse(data);
	} catch {
		return null;
	}
}
