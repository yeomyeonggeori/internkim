import { doublingDelayMilliseconds } from './failure';
import type { McpServerEntry } from './record-catalog';
import {
	ClientSideConnection,
	ndJsonStream,
	PROTOCOL_VERSION,
	RequestError,
	type Client,
	type ContentBlock,
	type RequestPermissionRequest,
	type RequestPermissionResponse,
	type SessionNotification,
	type StopReason
} from '@agentclientprotocol/sdk';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { KeptAttachment, WorkspaceFile } from './file-transfer';
import type { SessionBindingStore } from './session-binding-store';
import { replyThreadOf } from './conversation-post';
import { directConversationType } from './direct-conversation';
import { buzzPlatform } from './messenger-platform';
import { ToolProgress, checkpointFacts, progressOfToolCall, startedToolCallKind, updatedToolCallKind, type WorkWatcher } from './tool-progress';

export const defaultBlueclawACPSocketPath = '/run/internkim/acp/blueclaw-acp.sock';
export const sessionMetaKey = 'kim.intern/session';
export const messageMetaKey = 'kim.intern/message';

export type Requester = {
	email: string;
	name?: string;
	callingName?: string;
	handle?: string;
};

export type Addressing = {
	platform: string;
	conversationID: string;
	conversationType?: string;
	replyTargetID?: string;
	isThread?: boolean;
	responseLanguage?: string;
};

export type MessageFacts = {
	messageID: string;
	replyTargetID?: string;
	isThread?: boolean;
	context: Record<string, unknown>;
	answeredChoice?: Record<string, unknown>;
};

export const deliveryMetaKey = 'kim.intern/delivery';
export const deliveredExtensionMethod = '_kim.intern/delivered';
export const undeliveredExtensionMethod = '_kim.intern/undelivered';
export const deliveryEndedExtensionMethod = '_kim.intern/deliveryEnded';
export const handoffEndedExtensionMethod = '_kim.intern/handoffEnded';
export const handoffClosedExtensionMethod = '_kim.intern/handoffClosed';
export const messageDuringTurnExtensionMethod = '_kim.intern/messageDuringTurn';

export type Delivery = {
	deliveryID?: string;
	replyTargetID?: string;
	isFinal?: boolean;
	handoffID?: string;
	reply?: ReplyFacts;
};

export type HandoffClaim = 'open' | 'ended' | 'refused';

export type HandoffConversation = { conversationID: string; threadID: string; isDirect: boolean };

export type HandoffsForQuestions = {
	claim: (handoffID: string, requesterEmail: string, sessionID: string, conversation?: HandoffConversation) => Promise<HandoffClaim>;
	linkOf: (handoffID: string) => string;
	closeUnfinished: (handoffID: string) => Promise<void>;
};

export type EndedHandoff = { handoffID: string; sessionID: string };

export class AgentUnreachable extends Error {
	constructor(cause: unknown) {
		super(`the agent could not be reached: ${String(cause)}`, { cause });
		this.name = 'AgentUnreachable';
	}
}

async function fromTheAgent<T>(request: Promise<T>): Promise<T> {
	try {
		return await request;
	} catch (failure) {
		if (failure instanceof RequestError) throw failure;
		throw new AgentUnreachable(failure);
	}
}

export const directSessionsKeptPerSpeaker = 20;
const firstReconnectDelayMilliseconds = 250;
const longestReconnectDelayMilliseconds = 5_000;

export type ReplyFacts = Record<string, unknown>;

export type PostedReply = { message: string; attachments?: KeptAttachment[]; facts?: ReplyFacts };

export type PostToConversation = (addressing: Addressing, reply: PostedReply) => Promise<string>;

export type PostFileToConversation = (
	addressing: Addressing,
	requesterEmail: string,
	file: WorkspaceFile,
	facts?: ReplyFacts
) => Promise<string>;

export type EditInConversation = (addressing: Addressing, messageID: string, message: string) => Promise<void>;

export type DeleteInConversation = (addressing: Addressing, messageID: string) => Promise<void>;

export type ACPSessionSettings = {
	socketPath: string;
	workspaceRootPath: string;
	catalogFor: (requesterEmail: string, catalogTicket: string) => Promise<McpServerEntry[]>;
	postToConversation: PostToConversation;
	postFileToConversation: PostFileToConversation;
	editInConversation: EditInConversation;
	deleteInConversation: DeleteInConversation;
	sessions: SessionBindingStore;
	work?: WorkWatcher;
	postsProgressMessages?: boolean;
	handoffs?: HandoffsForQuestions;
	report?: (line: string) => void;
};

type PostOutcome = { messageID: string } | { reason: string };

export type SessionBinding = {
	sessionID: string;
	requester: Requester;
	addressing: Addressing;
	catalogTicket: string;
};

export class BlueclawACPClient {
	private readonly settings: ACPSessionSettings;
	private connection: ClientSideConnection | null = null;
	private connecting: Promise<ClientSideConnection> | null = null;
	private closeSocket: (() => void) | null = null;
	private isClosed = false;
	private readonly bindingBySpeaker = new Map<string, SessionBinding>();
	private readonly catalogBySession = new Map<string, string>();
	private readonly sessionsAtWork = new Set<string>();
	private readonly toolProgress: ToolProgress;

	constructor(settings: ACPSessionSettings) {
		this.settings = settings;
		this.toolProgress = new ToolProgress({
			postToConversation: settings.postToConversation,
			editInConversation: settings.editInConversation,
			deleteInConversation: settings.deleteInConversation,
			postsProgressMessages: settings.postsProgressMessages ?? true,
			work: settings.work,
			report: settings.report
		});
	}

	async connect(): Promise<void> {
		await this.agent();
	}

	close(): void {
		this.isClosed = true;
		this.closeSocket?.();
		this.closeSocket = null;
		this.connection = null;
		this.connecting = null;
		this.bindingBySpeaker.clear();
	}

	async restoreSessionBindings(): Promise<void> {
		for (const binding of await this.settings.sessions.list()) {
			this.bindingBySpeaker.set(speakerKeyOf(binding), binding);
			await this.catalogOf(binding);
		}
		void this.agent().catch(() => this.reconnectUntilItComesBack());
	}

	private catalogOf(binding: SessionBinding): Promise<McpServerEntry[]> {
		return this.settings.catalogFor(binding.requester.email, binding.catalogTicket);
	}

	private async loadSession(connection: ClientSideConnection, binding: SessionBinding, catalog: McpServerEntry[]): Promise<void> {
		await connection.loadSession({
			sessionId: binding.sessionID,
			cwd: this.settings.workspaceRootPath,
			mcpServers: catalog,
			_meta: { [sessionMetaKey]: { requester: binding.requester, addressing: binding.addressing } }
		});
		this.catalogBySession.set(binding.sessionID, catalogKeyOf(catalog));
	}

	private async keepCatalogCurrent(connection: ClientSideConnection, binding: SessionBinding): Promise<void> {
		const catalog = await this.catalogOf(binding);
		if (this.catalogBySession.get(binding.sessionID) === catalogKeyOf(catalog)) return;
		await this.loadSession(connection, binding, catalog);
	}

	async ask(
		requester: Requester,
		addressing: Addressing,
		message: string,
		facts?: MessageFacts
	): Promise<StopReason> {
		const agent = await fromTheAgent(this.agent());
		const sessionID = await fromTheAgent(this.sessionFor(agent, requester, addressing));
		this.sessionsAtWork.add(sessionID);
		try {
			const answer = await fromTheAgent(
				agent.prompt({
					sessionId: sessionID,
					prompt: [{ type: 'text', text: message }],
					...(facts ? { _meta: { [messageMetaKey]: messageMetaFrom(facts) } } : {})
				})
			);
			return answer.stopReason;
		} finally {
			this.sessionsAtWork.delete(sessionID);
		}
	}

	async settleDuringTurn(
		requester: Requester,
		addressing: Addressing,
		message: string,
		facts?: MessageFacts
	): Promise<boolean> {
		const agent = await fromTheAgent(this.agent());
		const sessionID = await fromTheAgent(this.sessionFor(agent, requester, addressing));
		const answer = await fromTheAgent(agent.request(messageDuringTurnExtensionMethod, messageDuringTurnRequest(sessionID, message, facts)));
		return isSettledIn(answer);
	}

	private async agent(): Promise<ClientSideConnection> {
		if (this.connection) return this.connection;
		if (!this.connecting) this.connecting = this.openConnection();
		try {
			return await this.connecting;
		} finally {
			this.connecting = null;
		}
	}

	private async openConnection(): Promise<ClientSideConnection> {
		const socket = await unixSocketStreams(this.settings.socketPath, () => this.socketEnded());
		this.closeSocket = socket.close;
		const connection: ClientSideConnection = new ClientSideConnection(
			() => this.asTheClient(),
			ndJsonStream(socket.writable, socket.readable)
		);
		await connection.initialize({
			protocolVersion: PROTOCOL_VERSION,
			clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } }
		});
		this.connection = connection;
		await this.loadSessionBindings(connection);
		return connection;
	}

	private socketEnded(): void {
		if (this.isClosed) return;
		if (!this.connection) return;
		this.connection = null;
		this.settings.report?.('blueclaw left the socket; reconnecting');
		void this.toolProgress.stopEverything();
		void this.reconnectUntilItComesBack();
	}

	private async reconnectUntilItComesBack(): Promise<void> {
		for (let failures = 1; !this.isClosed && !this.connection; failures++) {
			try {
				await this.agent();
				this.settings.report?.('blueclaw is back');
				return;
			} catch (failure) {
				this.settings.report?.(`blueclaw is not back yet: ${String(failure)}`);
				await Bun.sleep(doublingDelayMilliseconds(failures, firstReconnectDelayMilliseconds, longestReconnectDelayMilliseconds));
			}
		}
	}

	private async loadSessionBindings(connection: ClientSideConnection): Promise<void> {
		for (const binding of [...this.bindingBySpeaker.values()]) {
			await this.loadSession(connection, binding, await this.catalogOf(binding))
				.catch((failure) => {
					this.settings.report?.(`session ${binding.sessionID} would not load: ${String(failure)}`);
					this.bindingBySpeaker.delete(speakerKeyOf(binding));
				});
		}
	}

	private async sessionFor(
		agent: ClientSideConnection,
		requester: Requester,
		addressing: Addressing
	): Promise<string> {
		const speaker = speakerKey(addressing, requester.email);
		const binding = this.bindingBySpeaker.get(speaker);
		if (binding) {
			this.bindingBySpeaker.delete(speaker);
			this.bindingBySpeaker.set(speaker, binding);
			await this.keepCatalogCurrent(agent, binding);
			return binding.sessionID;
		}
		const catalogTicket = randomUUID();
		const catalog = await this.settings.catalogFor(requester.email, catalogTicket);
		const opened = await agent.newSession({
			cwd: this.settings.workspaceRootPath,
			mcpServers: catalog,
			_meta: { [sessionMetaKey]: { requester, addressing } }
		});
		this.catalogBySession.set(opened.sessionId, catalogKeyOf(catalog));
		const sessionBinding: SessionBinding = { sessionID: opened.sessionId, requester, addressing, catalogTicket };
		this.bindingBySpeaker.set(speaker, sessionBinding);
		await this.settings.sessions.save(sessionBinding);
		await this.closeOldestDirectSessions(agent, sessionBinding);
		return opened.sessionId;
	}

	private async closeOldestDirectSessions(agent: ClientSideConnection, opened: SessionBinding): Promise<void> {
		if (opened.addressing.conversationType !== directConversationType) return;
		const ofTheSpeaker = [...this.bindingBySpeaker.values()].filter((binding) => isSameSpeaker(binding, opened));
		const oldest = ofTheSpeaker.slice(0, -directSessionsKeptPerSpeaker).filter((binding) => !this.sessionsAtWork.has(binding.sessionID));
		for (const binding of oldest) await this.closeSession(agent, binding);
	}

	private async closeSession(agent: ClientSideConnection, binding: SessionBinding): Promise<void> {
		this.bindingBySpeaker.delete(speakerKeyOf(binding));
		this.catalogBySession.delete(binding.sessionID);
		await this.settings.sessions.forget(binding);
		await agent.closeSession({ sessionId: binding.sessionID }).catch((failure) => {
			this.settings.report?.(`session ${binding.sessionID} would not close: ${String(failure)}`);
		});
	}

	private asTheClient(): Client {
		return {
			sessionUpdate: (notification: SessionNotification) => this.readUpdate(notification),
			requestPermission: (request: RequestPermissionRequest) => this.refusePermissionRequest(request),
			extNotification: (method: string, params: Record<string, unknown>) => this.readExtensionNotification(method, params)
		};
	}

	private readUpdate(notification: SessionNotification): void {
		const update = notification.update;
		if (update.sessionUpdate === 'agent_thought_chunk' && update.content.type === 'text') {
			void this.showCheckpoint(notification.sessionId, update.content.text, deliveryOf(notification._meta));
			return;
		}
		if (update.sessionUpdate === startedToolCallKind || update.sessionUpdate === updatedToolCallKind) {
			void this.showToolProgress(notification.sessionId, update, deliveryOf(notification._meta));
			return;
		}
		if (update.sessionUpdate !== 'agent_message_chunk') return;
		void this.deliverChunk(notification.sessionId, update.content, deliveryOf(notification._meta));
	}

	private async showToolProgress(
		sessionID: string,
		call: Parameters<typeof progressOfToolCall>[0],
		delivery: Delivery
	): Promise<void> {
		const binding = this.sessionBindingOf(sessionID);
		if (!binding || !delivery.deliveryID) {
			this.settings.report?.(`progress for ${call.toolCallId} has no conversation or delivery to show in, so it was not shown`);
			return;
		}
		await this.toolProgress.showToolCall(delivery.deliveryID, addressedBy(binding, delivery), {
			...progressOfToolCall(call),
			requesterEmail: binding.requester.email
		});
	}

	private async showCheckpoint(sessionID: string, checkpoint: string, delivery: Delivery): Promise<void> {
		const binding = this.sessionBindingOf(sessionID);
		if (!binding || !delivery.deliveryID) {
			this.settings.report?.(`progress: ${checkpoint}`);
			return;
		}
		await this.toolProgress.showCheckpoint(delivery.deliveryID, addressedBy(binding, delivery), checkpoint);
	}

	private async deliverChunk(sessionID: string, content: ContentBlock, delivery: Delivery): Promise<void> {
		const binding = this.sessionBindingOf(sessionID);
		const outcome = binding
			? await attemptPost(() => this.post(content, binding, delivery))
			: { reason: `this relay holds no session ${sessionID}, so it has no conversation to post in` };
		await this.tellTheAgent(delivery, outcome);
	}

	private async post(
		content: ContentBlock,
		binding: SessionBinding,
		delivery: Delivery
	): Promise<string> {
		const addressing = addressedBy(binding, delivery);
		const post = this.posterOf(content, binding, addressing, delivery);
		if (!delivery.deliveryID) return post();
		if (!delivery.isFinal) return this.toolProgress.postAlong(delivery.deliveryID, addressing, post);
		return this.toolProgress.postFinal(delivery.deliveryID, addressing, post);
	}

	private posterOf(content: ContentBlock, binding: SessionBinding, addressing: Addressing, delivery: Delivery): () => Promise<string> {
		if (content.type === 'text') return () => this.postText(content.text, binding, addressing, delivery);
		if (content.type === 'resource_link') {
			return () => this.settings.postFileToConversation(addressing, binding.requester.email, workspaceFileOf(content), factsOfPost(delivery));
		}
		throw new Error(`this relay posts text and files, so a ${content.type} block did not reach the person`);
	}

	private async postText(text: string, binding: SessionBinding, addressing: Addressing, delivery: Delivery): Promise<string> {
		const question = await this.textOfQuestion(text, binding, delivery);
		return this.settings.postToConversation(addressing, { message: question, facts: factsOfPost(delivery) });
	}

	private async tellTheAgent(delivery: Delivery, outcome: PostOutcome): Promise<void> {
		if ('reason' in outcome) this.settings.report?.(`a message did not reach the person: ${outcome.reason}`);
		if (!delivery.deliveryID) return;
		const [method, report] =
			'messageID' in outcome
				? [deliveredExtensionMethod, deliveredReport(delivery.deliveryID, outcome.messageID)]
				: [undeliveredExtensionMethod, undeliveredReport(delivery.deliveryID, outcome.reason)];
		try {
			const agent = await this.agent();
			await agent.request(method, report);
		} catch (failure) {
			this.settings.report?.(`blueclaw was not told what became of ${delivery.deliveryID}: ${String(failure)}`);
		}
	}

	private async refusePermissionRequest(request: RequestPermissionRequest): Promise<RequestPermissionResponse> {
		this.settings.report?.(
			`blueclaw asked permission for ${request.toolCall.toolCallId} over the socket; a held call arrives as a message, so it was cancelled`
		);
		return cancelled;
	}

	private async readExtensionNotification(method: string, params: Record<string, unknown>): Promise<void> {
		if (method === deliveryEndedExtensionMethod) return this.endDelivery(params);
		if (method === handoffClosedExtensionMethod) return this.closeHandoff(params);
	}

	private async endDelivery(notice: Record<string, unknown>): Promise<void> {
		const deliveryID = deliveryEndedOf(notice);
		if (!deliveryID) {
			this.settings.report?.(`blueclaw ended a delivery without naming it: ${JSON.stringify(notice)}`);
			return;
		}
		await this.toolProgress.stop(deliveryID);
	}

	private async closeHandoff(notice: Record<string, unknown>): Promise<void> {
		const handoffID = handoffClosedOf(notice);
		if (!handoffID) {
			this.settings.report?.(`blueclaw closed a hand-over without naming it: ${JSON.stringify(notice)}`);
			return;
		}
		await this.settings.handoffs?.closeUnfinished(handoffID);
	}

	async reportHandoffEnded(ended: EndedHandoff): Promise<void> {
		const report = handoffEndedReport(ended.sessionID, ended.handoffID);
		for (let failures = 1; !this.isClosed; failures++) {
			try {
				const agent = await this.agent();
				await agent.request(handoffEndedExtensionMethod, report);
				return;
			} catch (failure) {
				this.settings.report?.(`blueclaw did not take the end of hand-over ${ended.handoffID}: ${String(failure)}`);
				if (failure instanceof RequestError) return;
				await Bun.sleep(doublingDelayMilliseconds(failures, firstReconnectDelayMilliseconds, longestReconnectDelayMilliseconds));
			}
		}
	}

	private async textOfQuestion(text: string, binding: SessionBinding, delivery: Delivery): Promise<string> {
		const handoffs = this.settings.handoffs;
		if (!delivery.handoffID) return text;
		if (!handoffs) throw new Error(`hand-over ${delivery.handoffID} has nowhere to be opened on this relay`);
		const claim = await handoffs.claim(delivery.handoffID, binding.requester.email, binding.sessionID, conversationInTheApp(addressedBy(binding, delivery)));
		if (claim === 'refused') throw new Error(`hand-over ${delivery.handoffID} belongs to someone other than this session's requester`);
		if (claim === 'ended') return text;
		return `${text}\n\n${handoffs.linkOf(delivery.handoffID)}`;
	}

	private sessionBindingOf(sessionID: string): SessionBinding | undefined {
		return [...this.bindingBySpeaker.values()].find((binding) => binding.sessionID === sessionID);
	}
}

const cancelled: RequestPermissionResponse = { outcome: { outcome: 'cancelled' } };

export function sessionPlaceOf(addressing: Addressing): string {
	const { conversationID, conversationType, replyTargetID } = addressing;
	return JSON.stringify(conversationType === directConversationType && replyTargetID ? [conversationID, replyTargetID] : [conversationID]);
}

function speakerKey(addressing: Addressing, requesterEmail: string): string {
	return JSON.stringify([sessionPlaceOf(addressing), emailKeyOf(requesterEmail)]);
}

function emailKeyOf(requesterEmail: string): string {
	return requesterEmail.trim().toLowerCase();
}

function isSameSpeaker(one: SessionBinding, other: SessionBinding): boolean {
	return one.addressing.conversationID === other.addressing.conversationID && emailKeyOf(one.requester.email) === emailKeyOf(other.requester.email);
}

function catalogKeyOf(catalog: McpServerEntry[]): string {
	return JSON.stringify(catalog.map(({ name, url }) => [name, url]));
}

export function speakerKeyOf(binding: Pick<SessionBinding, 'requester' | 'addressing'>): string {
	return speakerKey(binding.addressing, binding.requester.email);
}

function factsOfPost(delivery: Delivery): ReplyFacts | undefined {
	return delivery.isFinal ? delivery.reply : { ...delivery.reply, ...checkpointFacts };
}

async function attemptPost(post: () => Promise<string>): Promise<PostOutcome> {
	try {
		return { messageID: await post() };
	} catch (failure) {
		return { reason: String(failure) };
	}
}

export function deliveryOf(meta: Record<string, unknown> | null | undefined): Delivery {
	const carried = meta?.[deliveryMetaKey];
	if (typeof carried !== 'object' || carried === null) return {};
	const deliveryID = nonEmptyStringIn(carried, 'deliveryID');
	const replyTargetID = nonEmptyStringIn(carried, 'replyTargetID');
	const handoffID = nonEmptyStringIn(carried, 'handoffID');
	const reply: unknown = Reflect.get(carried, 'reply');
	return {
		...(deliveryID ? { deliveryID } : {}),
		...(handoffID ? { handoffID } : {}),
		...(replyTargetID ? { replyTargetID } : {}),
		...(Reflect.get(carried, 'isFinal') === true ? { isFinal: true } : {}),
		...(isARecord(reply) ? { reply } : {})
	};
}

function isARecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyStringIn(carried: object, name: string): string | undefined {
	const value: unknown = Reflect.get(carried, name);
	return typeof value === 'string' && value !== '' ? value : undefined;
}

export function deliveredReport(deliveryID: string, messageID: string): Record<string, string> {
	return { deliveryID, messageID };
}

export function undeliveredReport(deliveryID: string, reason: string): Record<string, string> {
	return { deliveryID, reason };
}

export function deliveryEndedOf(notice: Record<string, unknown>): string | undefined {
	return nonEmptyStringIn(notice, 'deliveryID');
}

export function handoffClosedOf(notice: Record<string, unknown>): string | undefined {
	return nonEmptyStringIn(notice, 'handoffID');
}

export function messageDuringTurnRequest(sessionID: string, message: string, facts?: MessageFacts): Record<string, unknown> {
	return {
		sessionId: sessionID,
		prompt: [{ type: 'text', text: message }],
		...(facts ? { _meta: { [messageMetaKey]: messageMetaFrom(facts) } } : {})
	};
}

export function isSettledIn(answer: unknown): boolean {
	return typeof answer === 'object' && answer !== null && Reflect.get(answer, 'isSettled') === true;
}

export function handoffEndedReport(sessionID: string, handoffID: string): Record<string, string> {
	return { sessionId: sessionID, handoffID };
}

function addressedBy(binding: SessionBinding, delivery: Delivery): Addressing {
	if (!delivery.replyTargetID) return binding.addressing;
	return { ...binding.addressing, replyTargetID: delivery.replyTargetID };
}

function conversationInTheApp(addressing: Addressing): HandoffConversation | undefined {
	if (addressing.platform !== buzzPlatform) return undefined;
	return {
		conversationID: addressing.conversationID,
		threadID: replyThreadOf(addressing),
		isDirect: addressing.conversationType === directConversationType
	};
}

const unnamedContentType = 'application/octet-stream';

function workspaceFileOf(link: { name: string; uri: string; mimeType?: string | null }): WorkspaceFile {
	if (!URL.canParse(link.uri) || new URL(link.uri).protocol !== 'file:') {
		throw new Error(`the agent named ${link.name} by ${link.uri}, which is not a file on this computer`);
	}
	return { filename: link.name, workspacePath: fileURLToPath(link.uri), contentType: link.mimeType || unnamedContentType };
}

export function messageMetaFrom(facts: MessageFacts): Record<string, unknown> {
	return {
		messageID: facts.messageID,
		...(facts.replyTargetID ? { replyTargetID: facts.replyTargetID } : {}),
		...(facts.isThread ? { isThread: true } : {}),
		context: facts.context,
		...(facts.answeredChoice ? { answeredChoice: facts.answeredChoice } : {})
	};
}

type SocketStreams = {
	readable: ReadableStream<Uint8Array>;
	writable: WritableStream<Uint8Array>;
	close: () => void;
};

async function unixSocketStreams(
	socketPath: string,
	whenEnded: () => void
): Promise<SocketStreams> {
	let deliver: (chunk: Uint8Array) => void = () => {};
	let finish: () => void = () => {};
	let isFinished = false;
	const readable = new ReadableStream<Uint8Array>({
		start(controller) {
			deliver = (chunk) => controller.enqueue(chunk);
			finish = () => {
				if (isFinished) return;
				isFinished = true;
				controller.close();
				whenEnded();
			};
		}
	});
	const socket = await Bun.connect({
		unix: socketPath,
		socket: {
			data: (_socket, chunk) => deliver(new Uint8Array(chunk)),
			close: () => finish(),
			error: () => finish()
		}
	});
	const writable = new WritableStream<Uint8Array>({
		write(chunk) {
			socket.write(chunk);
		},
		close() {
			socket.end();
		}
	});
	return { readable, writable, close: () => socket.end() };
}
