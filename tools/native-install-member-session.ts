// One member's half of the native-install rig's step 5, over the wire the
// browser uses and no other. It signs in through GoTrue with a password,
// carries the access token to the connection gateway as the
// `internkim.bearer.` subprotocol a browser is forced to use, and then asks the
// company the same two calls `web/src/lib/messenger/messenger-api.ts` asks to
// put a message in a conversation.
//
// What it observes is printed as one JSON document on stdout, so the rig reads
// what happened rather than an exit code. The gateway's admin token and the
// server key are deliberately absent: this session authenticates the way a
// person does, and every answer it receives came back over the socket the
// guest's own relay is holding.

import { typingEventKind } from '../web/src/lib/messenger/typing-signal';
import { transferThroughTheHost, type HostConnection } from '../web/src/lib/transfer/host-transfer';
import { newUploadPath } from '../web/src/lib/file-store/address';
import { chunksOf, putInStore, type StoreAccess } from '../web/src/lib/file-store/store';
import { outgoingAttachmentOf, type AttachmentFile } from './native-install-member-attachment';

type Frame = Record<string, unknown>;

type Answer = { status: number; body: unknown };

type KeptAttachment = { address: string; digest: string; sizeBytes: number; filename: string; contentType: string };

const settings = {
	projectURL: required('MEMBER_SESSION_PROJECT_URL'),
	publishableKey: required('MEMBER_SESSION_PUBLISHABLE_KEY'),
	gatewayURL: required('MEMBER_SESSION_GATEWAY_URL'),
	companyID: required('MEMBER_SESSION_COMPANY_ID'),
	email: required('MEMBER_SESSION_EMAIL'),
	password: required('MEMBER_SESSION_PASSWORD'),
	messageText: process.env.MEMBER_SESSION_MESSAGE?.trim() ?? '',
	keepsTalking: process.env.MEMBER_SESSION_KEEPS_TALKING === '1',
	answerTimeoutMilliseconds: Number(process.env.MEMBER_SESSION_ANSWER_TIMEOUT_MS ?? 60_000),
	typingWaitMilliseconds: Number(process.env.MEMBER_SESSION_TYPING_WAIT_MS ?? 0),
	parentID: process.env.MEMBER_SESSION_PARENT_ID?.trim() ?? '',
	timeZone: process.env.MEMBER_SESSION_TIME_ZONE?.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone,
	attachmentFiles: JSON.parse(process.env.MEMBER_SESSION_ATTACHMENTS ?? '[]') as AttachmentFile[],
	awaitedReply: process.env.MEMBER_SESSION_AWAITED_REPLY?.trim() ?? '',
	replyWaitMilliseconds: Number(process.env.MEMBER_SESSION_REPLY_WAIT_MS ?? 0),
	conversationID: process.env.MEMBER_SESSION_CONVERSATION_ID?.trim() ?? '',
	sendOncePathExists: process.env.MEMBER_SESSION_SEND_ONCE_PATH_EXISTS?.trim() ?? ''
};

function required(name: string): string {
	const value = process.env[name]?.trim();
	if (!value) throw new Error(`set ${name}`);
	return value;
}

type SignedIn = { accessToken: string; algorithm: string; accountID: string };

async function signIn(): Promise<SignedIn> {
	const response = await fetch(`${settings.projectURL}/auth/v1/token?grant_type=password`, {
		method: 'POST',
		headers: { apikey: settings.publishableKey, 'Content-Type': 'application/json' },
		body: JSON.stringify({ email: settings.email, password: settings.password })
	});
	const document = (await response.json()) as { access_token?: string; user?: { id?: string } };
	if (!response.ok || !document.access_token) {
		throw new Error(`${settings.email} could not sign in: ${response.status} ${JSON.stringify(document)}`);
	}
	return { accessToken: document.access_token, algorithm: algorithmOf(document.access_token), accountID: document.user?.id ?? '' };
}

function algorithmOf(token: string): string {
	const header = JSON.parse(Buffer.from(token.split('.')[0] ?? '', 'base64url').toString()) as {
		alg?: string;
	};
	return header.alg ?? '';
}

class MemberConnection {
	private readonly waiting = new Map<string, (answer: Answer) => void>();
	private readonly listeners = new Set<(event: Frame) => void>();
	readonly delivered: Frame[] = [];
	private presence: Frame | null = null;

	private constructor(private readonly socket: WebSocket) {}

	static async open(accessToken: string): Promise<MemberConnection> {
		const url = `${settings.gatewayURL.replace(/\/+$/, '')}/company/${encodeURIComponent(settings.companyID)}/client`;
		const socket = new WebSocket(url, [`internkim.bearer.${accessToken}`]);
		const connection = new MemberConnection(socket);
		socket.addEventListener('message', (message) => connection.receive(message.data));
		await new Promise<void>((resolve, reject) => {
			const refuse = setTimeout(
				() => reject(new Error('the gateway never opened the member socket')),
				30_000
			);
			socket.addEventListener('open', () => {
				clearTimeout(refuse);
				resolve();
			});
			socket.addEventListener('error', () => {
				clearTimeout(refuse);
				reject(new Error('the gateway refused the member socket'));
			});
		});
		return connection;
	}

	private receive(data: unknown): void {
		if (typeof data !== 'string') return;
		let frame: Frame;
		try {
			frame = JSON.parse(data) as Frame;
		} catch {
			return;
		}
		if (frame.kind === 'presence') {
			this.presence = frame;
			return;
		}
		if (frame.kind === 'deliver') {
			this.delivered.push(frame);
			const event = frame.event;
			if (typeof event === 'object' && event !== null) {
				for (const listener of this.listeners) listener(event as Frame);
			}
			return;
		}
		if (frame.kind !== 'result' || typeof frame.requestID !== 'string') return;
		const settle = this.waiting.get(frame.requestID);
		if (!settle) return;
		this.waiting.delete(frame.requestID);
		settle({ status: typeof frame.status === 'number' ? frame.status : 0, body: frame.body });
	}

	// The gateway sends this unasked the moment the socket is accepted, and it
	// is the only thing on the wire that tells a member whether the company's
	// own machine is holding the other half.
	async whetherTheHostIsConnected(): Promise<Frame> {
		const deadline = Date.now() + 10_000;
		while (Date.now() < deadline) {
			if (this.presence) return this.presence;
			await Bun.sleep(100);
		}
		throw new Error('the gateway sent no presence frame');
	}

	ask(capability: string, body: Record<string, unknown> = {}): Promise<Answer> {
		const requestID = crypto.randomUUID();
		const answered = new Promise<Answer>((resolve) => {
			const unanswered = setTimeout(() => {
				if (!this.waiting.delete(requestID)) return;
				resolve({ status: 0, body: { error: `${capability} was never answered` } });
			}, settings.answerTimeoutMilliseconds);
			this.waiting.set(requestID, (answer) => {
				clearTimeout(unanswered);
				resolve(answer);
			});
		});
		this.socket.send(JSON.stringify({ kind: 'call', requestID, capability, body }));
		return answered;
	}

	listen(listener: (event: Frame) => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	async untilAnotherSays(conversationID: string, memberExternalID: string, phrase: string, waitMilliseconds: number): Promise<Frame | null> {
		const deadline = Date.now() + waitMilliseconds;
		while (Date.now() < deadline) {
			const listed = await this.ask('person.messages.list', { conversationID });
			const reply = anotherMessageSaying(listed, memberExternalID, phrase);
			if (reply) return { ...reply, landedAt: Date.now() };
			await this.untilSomethingIsDeliveredIn(conversationID, 1_000);
		}
		return null;
	}

	private async untilSomethingIsDeliveredIn(conversationID: string, waitMilliseconds: number): Promise<void> {
		await new Promise<void>((resolve) => {
			const stopListening = this.listen((event) => {
				if (event.conversationID !== conversationID) return;
				clearTimeout(timer);
				stopListening();
				resolve();
			});
			const timer = setTimeout(() => {
				stopListening();
				resolve();
			}, waitMilliseconds);
		});
	}

	async untilSomeoneTypesIn(conversationID: string, waitMilliseconds: number): Promise<void> {
		const deadline = Date.now() + waitMilliseconds;
		while (Date.now() < deadline) {
			if (this.delivered.some((frame) => isTypingIn(frame, conversationID))) return;
			await Bun.sleep(100);
		}
	}

	isOpen(): boolean {
		return this.socket.readyState === WebSocket.OPEN;
	}

	close(): void {
		this.socket.close();
	}
}

function isTypingIn(frame: Frame, conversationID: string): boolean {
	const event = frame.event;
	if (typeof event !== 'object' || event === null) return false;
	return 'kind' in event && event.kind === typingEventKind && 'conversationID' in event && event.conversationID === conversationID;
}

function anotherMessageSaying(listed: Answer, memberExternalID: string, phrase: string): Frame | undefined {
	const messages = (listed.body as { messages?: Frame[] } | null)?.messages ?? [];
	return messages.find(
		(message) => message.authorExternalID !== memberExternalID && typeof message.body === 'string' && message.body.includes(phrase)
	);
}

function answerField(answer: Answer, name: string): string {
	const held = (answer.body as Record<string, unknown> | null)?.[name];
	return typeof held === 'string' ? held : '';
}

function keptAttachmentOf(result: unknown, file: Pick<AttachmentFile, 'filename' | 'contentType'>): KeptAttachment {
	const kept = (result as { attachment?: Partial<KeptAttachment> } | null)?.attachment;
	if (!kept || typeof kept.address !== 'string' || typeof kept.digest !== 'string') {
		throw new Error(`the company computer kept ${file.filename} and said nothing about where: ${JSON.stringify(result)}`);
	}
	return {
		address: kept.address,
		digest: kept.digest,
		sizeBytes: typeof kept.sizeBytes === 'number' ? kept.sizeBytes : 0,
		filename: typeof kept.filename === 'string' ? kept.filename : file.filename,
		contentType: typeof kept.contentType === 'string' ? kept.contentType : file.contentType
	};
}

async function memberIDOf(session: SignedIn): Promise<string> {
	const response = await fetch(`${settings.projectURL}/rest/v1/member?select=id&user_id=eq.${encodeURIComponent(session.accountID)}`, {
		headers: { apikey: settings.publishableKey, Authorization: `Bearer ${session.accessToken}` }
	});
	const rows = (await response.json()) as { id?: string }[];
	const memberID = response.ok ? rows[0]?.id : undefined;
	if (!memberID) throw new Error(`${settings.email} is no member the record knows: ${response.status} ${JSON.stringify(rows)}`);
	return memberID;
}

type Uploader = { memberID: string; access: StoreAccess };

async function uploaderOf(session: SignedIn): Promise<Uploader> {
	const access = { projectURL: settings.projectURL, apiKey: settings.publishableKey, accessToken: async () => session.accessToken };
	return { memberID: await memberIDOf(session), access };
}

async function uploadedBy({ memberID, access }: Uploader, content: Blob, contentType: string): Promise<string> {
	const path = newUploadPath(settings.companyID, memberID);
	await putInStore(access, path, { contentType, totalBytes: content.size, chunks: chunksOf(content) });
	return path;
}

async function keptAttachments(connection: MemberConnection, uploader: Uploader): Promise<KeptAttachment[]> {
	const kept: KeptAttachment[] = [];
	for (const file of settings.attachmentFiles) {
		kept.push(await keptAttachment(connection, uploader, file));
	}
	return kept;
}

async function keptAttachment(connection: MemberConnection, uploader: Uploader, file: AttachmentFile): Promise<KeptAttachment> {
	const outgoing = await outgoingAttachmentOf(file);
	const object = await uploadedBy(uploader, outgoing.content, outgoing.contentType);
	const hostConnection: HostConnection = {
		call: (call) => connection.ask(call.capability, call.body ?? {}),
		listen: (listener) => connection.listen((event) => listener(event as Parameters<typeof listener>[0]))
	};
	const result = await transferThroughTheHost(hostConnection, {
		capability: 'person.media.upload',
		body: { filename: outgoing.filename, object, contentType: outgoing.contentType }
	});
	return keptAttachmentOf(result, outgoing);
}

type Talk = { connection: MemberConnection; conversationID: string };

type Said = { talk: Talk | null; answer: Record<string, unknown> };

async function startTalking(): Promise<Talk> {
	const session = await signIn();
	const connection = await MemberConnection.open(session.accessToken);
	if (settings.conversationID) return { connection, conversationID: settings.conversationID };
	const conversation = await connection.ask('person.dm.ensure', { counterpartExternalIDs: [] });
	const conversationID = answerField(conversation, 'id');
	if (conversationID) return { connection, conversationID };
	connection.close();
	throw new Error(`person.dm.ensure answered ${conversation.status}: ${JSON.stringify(conversation.body)}`);
}

function reasonOf(failure: unknown): string {
	return failure instanceof Error ? failure.message : String(failure);
}

async function said(talk: Talk | null, text: string): Promise<Said> {
	const startedAt = Date.now();
	try {
		const open = talk?.connection.isOpen() ? talk : await startTalking();
		const sent = await open.connection.ask('person.message.send', { conversationID: open.conversationID, body: text, timeZone: settings.timeZone });
		const answer = { status: sent.status, messageID: answerField(sent, 'id'), body: sent.body, startedAt, answeredAt: Date.now() };
		if (sent.status !== 0) return { talk: open, answer };
		open.connection.close();
		return { talk: null, answer };
	} catch (failure) {
		return { talk: null, answer: { status: 0, error: reasonOf(failure), startedAt, answeredAt: Date.now() } };
	}
}

async function keepTalking(): Promise<void> {
	let talk: Talk | null = null;
	for await (const line of console) {
		const text = line.trim();
		if (!text) continue;
		const answered = await said(talk, text);
		talk = answered.talk;
		console.log(JSON.stringify(answered.answer));
	}
	talk?.connection.close();
}

async function untilTheRigSaysSend(): Promise<void> {
	if (!settings.sendOncePathExists) return;
	while (!(await Bun.file(settings.sendOncePathExists).exists())) await Bun.sleep(20);
}

async function sayOnce(): Promise<void> {
	if (!settings.messageText) throw new Error('set MEMBER_SESSION_MESSAGE');
	const session = await signIn();
	const connection = await MemberConnection.open(session.accessToken);
	const presence = await connection.whetherTheHostIsConnected();
	const store = settings.attachmentFiles.length > 0 ? await uploaderOf(session) : undefined;
	await untilTheRigSaysSend();
	const attachments = store ? await keptAttachments(connection, store) : [];

	const conversation = settings.conversationID ? null : await connection.ask('person.dm.ensure', { counterpartExternalIDs: [] });
	const conversationID = conversation ? answerField(conversation, 'id') : settings.conversationID;
	const sentAtMilliseconds = Date.now();
	const sent = await connection.ask('person.message.send', {
		conversationID,
		body: settings.messageText,
		...(settings.parentID ? { parentID: settings.parentID } : {}),
		...(attachments.length > 0 ? { attachments } : {}),
		timeZone: settings.timeZone
	});
	await connection.untilSomeoneTypesIn(conversationID, settings.typingWaitMilliseconds);
	const reply = settings.awaitedReply
		? await connection.untilAnotherSays(conversationID, answerField(sent, 'authorExternalID'), settings.awaitedReply, settings.replyWaitMilliseconds)
		: null;
	connection.close();

	console.log(
		JSON.stringify({
			tokenAlgorithm: session.algorithm,
			presence,
			conversation: conversation ? { status: conversation.status, id: conversationID, body: conversation.body } : null,
			conversationID,
			sentAtMilliseconds,
			sent: { status: sent.status, messageID: answerField(sent, 'id'), body: sent.body },
			attachments,
			reply,
			delivered: connection.delivered,
			typing: connection.delivered.filter((frame) => isTypingIn(frame, conversationID)).map((frame) => frame.event)
		})
	);
}

await (settings.keepsTalking ? keepTalking() : sayOnce());
