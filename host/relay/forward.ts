import { isBrowserHandoffCapability } from './browser-handoff';
import type { Answered } from './held-asks';
import { leafNameOf, type UploadedFile, type MailAttachmentReference } from './file-transfer';
import { isBrowserScreenCapability } from './watched-screens';
import { TransferFailed } from '../../web/src/lib/file-store/store';
import { reasonOf } from './failure';
import { chatdRestartWaitMilliseconds, fetchWhenChatdListens } from './chatd-reach';
import { channelOwnerAddCapability, seatedOwnerOf, type SeatedOwner } from './seated-owner';
import { conversationIDsMarkedRead, readMarkAllCapability, readMarkCapability } from './read-clearing';
import {
	channelCreateCapability,
	createdChannelIDOf,
	seatAdministratorsInCreatedChannel,
	seatAdministratorsPath
} from './channel-administrators';
import { channelArchivePath, isChannelArchiveCapability, serveChannelArchive, type ChannelArchiveAction } from './channel-archive';

export type Call = {
	callID?: string;
	capability?: string;
	body?: Record<string, unknown>;
};

export type Answer = { callID: string; status: number; body: unknown };

const personPrefix = 'person.';
// Somebody is invited on the company and given a Linux user here, so this
// device has to hear about it rather than wait for its own timer to come round.
export const directoryChangedCapability = 'directory.changed';
const sendCapability = 'person.message.send';
const capabilitiesABlockRefuses = new Set([
	sendCapability,
	'person.message.edit',
	'person.reaction.add',
	'person.typing.send'
]);
const prepareMediaCapability = 'person.media.prepare';
const uploadMediaCapability = 'person.media.upload';
const downloadFileCapability = 'person.files.download';
const uploadFileCapability = 'person.files.upload';
const downloadMailAttachmentCapability = 'person.mail.attachment.download';
const registrationPrefix = 'person.credential.';
const issueCapability = 'person.credential.issue';
const mailPrefix = 'person.mail.';
const workspacePrefixes = ['person.memory.', 'person.files.', 'person.runs.', 'person.buzz.', 'person.task.', 'person.skills.', 'person.persona.', 'person.agent_learning.'];
export const apiRequestCapability = 'person.api.request';
export const apiFileCapability = 'person.api.file';
export const apiPictureCapability = 'person.api.picture';
const setPictureCapability = 'person.profile.picture.set';
const webhooksAllowCapability = 'person.channel.webhooks.allow';
export const tellCapability = 'person.message.tell';
export const workspaceRootsCapability = 'person.files.roots';
export const defaultAdmindSocketPath = '/run/internkim/admind.sock';
export const requesterEmailHeader = 'X-INTERNKIM-REQUESTER-EMAIL';
const requesterPermissionHeader = 'X-INTERNKIM-REQUESTER-PERMISSION';
// Bun's fetch refuses a body on OPTIONS as well as on GET and HEAD.
const methodsThatCarryNoBody = new Set(['GET', 'HEAD', 'OPTIONS']);
const admindHost = 'http://internkim';
const workspaceFilePath = '/files/api/file';
const workspaceDownloadPath = '/files/api/download';
const tellPath = '/tell/api/direct-message';
const browserScreenPath = '/browser-screen/api/';

export function mailOperationOf(capability: string): string | null {
	if (!capability.startsWith(mailPrefix)) return null;
	const operation = capability.slice(mailPrefix.length);
	return /^[a-z]+$/.test(operation) ? operation : null;
}

export function isPersonCapability(capability: string): boolean {
	return capability.startsWith(personPrefix);
}

export function isRegistrationCapability(capability: string): boolean {
	return capability.startsWith(registrationPrefix);
}

export function isWorkspaceCapability(capability: string): boolean {
	return workspacePrefixes.some((prefix) => capability.startsWith(prefix));
}

export type PublicAPIRequest = {
	method: string;
	path: string;
	query: string;
	permission: string;
	requester: string;
	payload: unknown;
};

export function publicAPIRequestOf(body: Record<string, unknown>): PublicAPIRequest | null {
	const method = typeof body.method === 'string' ? body.method.trim().toUpperCase() : '';
	const path = typeof body.path === 'string' ? body.path : '';
	const requester = oneHeaderLine(body.requester);
	const permission = oneHeaderLine(body.permission);
	if (!method || !requester || !permission) return null;
	if (!path.startsWith('/')) return null;
	return { method, path, query: queryOf(body.query), permission, requester, payload: body.payload };
}

function oneHeaderLine(given: unknown): string {
	if (typeof given !== 'string') return '';
	const written = given.trim();
	return written.includes('\r') || written.includes('\n') || written.includes('\0') ? '' : written;
}

function queryOf(given: unknown): string {
	if (typeof given !== 'string' || given === '') return '';
	return given.startsWith('?') ? given : `?${given}`;
}

export function admindAPIURL(request: PublicAPIRequest): string {
	return `${admindHost}/api/v1${request.path}${request.query}`;
}

export function browserScreenURL(question: string): string {
	return `${admindHost}${browserScreenPath}${question}`;
}

export function workspaceFileURL(path: string): string {
	return `${admindHost}${workspaceFilePath}?path=${encodeURIComponent(path)}`;
}

export const mediaHeldURL = `${admindHost}/media/api/held`;

export const mediaNamedURL = `${admindHost}/media/api/named`;

export function workspaceDownloadURL(path: string): string {
	return `${admindHost}${workspaceDownloadPath}?path=${encodeURIComponent(path)}`;
}

export function mailAttachmentFileURL(attachment: MailAttachmentReference): string {
	const message = `${encodeURIComponent(attachment.mailbox)}/${encodeURIComponent(attachment.messageUID)}`;
	return `${admindHost}/mail/api/messages/${message}/attachment/file?part=${encodeURIComponent(attachment.partID)}`;
}

export type AdmindCall = {
	method: string;
	url: string;
	requester: string;
	permission?: string;
	contentType?: string;
	range?: string;
	body?: string | ReadableStream<Uint8Array>;
};

export async function forwardToAdmind(
	socketPath: string,
	call: AdmindCall
): Promise<{ status: number; body: unknown }> {
	const response = await askAdmind(socketPath, call);
	return { status: response.status, body: await answerBodyOf(response) };
}

export function askAdmind(socketPath: string, call: AdmindCall): Promise<Response> {
	return fetch(call.url, {
		unix: socketPath,
		method: call.method,
		headers: {
			[requesterEmailHeader]: call.requester,
			...(call.permission ? { [requesterPermissionHeader]: call.permission } : {}),
			...(call.contentType ? { 'Content-Type': call.contentType } : {}),
			...(call.range ? { Range: call.range } : {})
		},
		body: call.body
	}).catch((unreachable) => {
		throw new Error(`admind did not answer on ${socketPath}: ${reasonOf(unreachable)}`);
	});
}

export function forwardToAdmindAPI(
	socketPath: string,
	request: PublicAPIRequest
): Promise<{ status: number; body: unknown }> {
	const carriesPayload = !methodsThatCarryNoBody.has(request.method) && request.payload !== undefined;
	return forwardToAdmind(socketPath, {
		method: request.method,
		url: admindAPIURL(request),
		requester: request.requester,
		permission: request.permission,
		contentType: carriesPayload ? 'application/json' : '',
		body: carriesPayload ? JSON.stringify(request.payload) : undefined
	});
}

export async function answerBodyOf(response: Response): Promise<unknown> {
	const text = await response.text();
	if (!text.trim()) return null;
	try {
		return JSON.parse(text);
	} catch {
		return response.ok ? text : { error: text.trim() };
	}
}

export async function forwardToChatd(
	chatdBaseURL: string,
	platform: string,
	capability: string,
	body: Record<string, unknown>,
	largestBytes: number,
	restartWaitMilliseconds = chatdRestartWaitMilliseconds
): Promise<{ status: number; body: unknown }> {
	const url = `${chatdBaseURL}/v1/platform/${encodeURIComponent(platform)}/${encodeURIComponent(capability)}`;
	const request = {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ ...body, largestBytes })
	};
	const response = await fetchWhenChatdListens(url, request, restartWaitMilliseconds).catch((unreachable) => {
		throw new Error(`${chatdBaseURL} did not answer: ${reasonOf(unreachable)}`);
	});
	return { status: response.status, body: await response.json().catch(() => null) };
}

export type Served = { status: number; body: unknown; replyTo: string | null };

export type Dispatch = {
	messageArrived: (conversationID: string, messageID: string) => void;
	conversationRead: (memberID: string, body: Record<string, unknown>) => void;
	serveAsset: (capability: string, body: Record<string, unknown>) => Promise<unknown>;
	serveMessenger: (capability: string, body: Record<string, unknown>) => Promise<{ status: number; body: unknown }>;
	askAdmindAPI: (request: PublicAPIRequest) => Promise<{ status: number; body: unknown }>;
	emailOfMember: (memberID: string) => Promise<string | null>;
	tellAdmindTheDirectoryChanged: () => Promise<{ status: number; body: unknown }>;
	askChatd: (
		capability: string,
		body: Record<string, unknown>,
		largestBytes?: number
	) => Promise<{ status: number; body: unknown }>;
	transfer: FileTransfer;
	askAdmindAsRequester: (call: AdmindCall) => Promise<{ status: number; body: unknown }>;
	askMaild: (operation: string, body: Record<string, unknown>) => Promise<{ status: number; body: unknown }>;
	mailAccountOf: (memberID: string) => Promise<Record<string, unknown> | null>;
	invalidateMailAccount: (memberID: string) => void;
	connectMessengerAccount: (memberID: string, account: ConnectedAccount) => Promise<void>;
	messengerCredentialOf: (memberID: string) => Promise<ActorCredential | null>;
	serveBrowserHandoff: (capability: string, body: Record<string, unknown>, memberID: string) => Promise<{ status: number; body: unknown }>;
	serveBrowserScreen: (capability: string, memberID: string) => Promise<{ status: number; body: unknown }>;
	forgetRefusedMessengerCredential: (memberID: string) => void;
	muteSeatedOwner: (seated: SeatedOwner) => Promise<void>;
	blockedSendRefusal: (memberID: string, conversationID: string, actor: ActorCredential) => Promise<Answered | undefined>;
};

export type ConnectedAccount = { kind: string; externalID: string; name: string; secret: string };

export type ActorCredential = { kind: string; secret: string };

export const loginRefusedReason = 'login-refused';

export function isLoginRefusal(answer: Answered): boolean {
	if (answer.status !== 401) return false;
	const body = answer.body;
	return typeof body === 'object' && body !== null && 'reason' in body && body.reason === loginRefusedReason;
}

export type FileTransfer = {
	prepareMedia: (memberID: string, actor: ActorCredential, body: Record<string, unknown>) => Promise<Answered>;
	takeUploadIntoMessenger: (
		memberID: string,
		actor: ActorCredential,
		requesterEmail: string,
		body: Record<string, unknown>
	) => Promise<Answered>;
	prepareWorkspaceFile: (memberID: string, requesterEmail: string, body: Record<string, unknown>) => Promise<Answered>;
	takeUploadIntoWorkspace: (memberID: string, requesterEmail: string, body: Record<string, unknown>) => Promise<Answered>;
	keepInTheMessenger: (requesterEmail: string, object: string, actor: ActorCredential) => Promise<{ address: string }>;
	prepareMailAttachment: (memberID: string, requesterEmail: string, body: Record<string, unknown>) => Promise<Answered>;
	writeUploadIntoWorkspace: (kept: UploadedFile, path: string) => Promise<{ path: string; sizeBytes: number }>;
};

export async function serveCallForMember(
	dispatch: Dispatch,
	call: Call,
	memberID: string
): Promise<Served> {
	const capability = call.capability ?? '';
	const body = call.body ?? {};

	if (isRegistrationCapability(capability)) {
		return { ...(await serveRegistration(dispatch, capability, body, memberID)), replyTo: memberID };
	}
	return serveForMember(dispatch, capability, body, memberID);
}

async function serveForMember(
	dispatch: Dispatch,
	capability: string,
	body: Record<string, unknown>,
	replyTo: string
): Promise<Served> {
	if (isBrowserHandoffCapability(capability)) {
		return { ...(await dispatch.serveBrowserHandoff(capability, body, replyTo)), replyTo };
	}
	if (isBrowserScreenCapability(capability)) {
		return { ...(await dispatch.serveBrowserScreen(capability, replyTo)), replyTo };
	}
	if (!isPersonCapability(capability)) {
		return { status: 200, body: await dispatch.serveAsset(capability, body), replyTo };
	}

	if (capability === downloadMailAttachmentCapability) {
		return { ...(await serveMailAttachmentDownload(dispatch, body, replyTo)), replyTo };
	}
	const operation = mailOperationOf(capability);
	if (operation) return { ...(await serveMail(dispatch, operation, body, replyTo)), replyTo };

	if (isWorkspaceCapability(capability)) {
		return { ...(await serveWorkspace(dispatch, capability, body, replyTo)), replyTo };
	}

	if (isChannelArchiveCapability(capability)) {
		return { ...(await serveChannelArchive(channelArchiveAskingFor(dispatch, replyTo), capability, body)), replyTo };
	}

	// Acting as a person on their messenger means holding their credential.
	// The company's own server resolves it; the browser used to carry it, and
	// that is the whole reason it had to be handed one in the clear.
	const actor = await dispatch.messengerCredentialOf(replyTo);
	if (!actor) return { ...noMessengerAccount(), replyTo };
	const answered = await serveAsActor(dispatch, capability, body, replyTo, actor);
	if (!isLoginRefusal(answered)) return { ...answered, replyTo };

	dispatch.forgetRefusedMessengerCredential(replyTo);
	const reread = await dispatch.messengerCredentialOf(replyTo);
	if (!reread) return { ...noMessengerAccount(), replyTo };
	if (reread.secret === actor.secret) return { ...answered, replyTo };
	return { ...(await serveAsActor(dispatch, capability, body, replyTo, reread)), replyTo };
}

function noMessengerAccount(): Answered {
	return { status: 409, body: { error: 'this member has connected no messenger account' } };
}

async function serveAsActor(
	dispatch: Dispatch,
	capability: string,
	body: Record<string, unknown>,
	memberID: string,
	actor: ActorCredential
): Promise<Answered> {
	if (capabilitiesABlockRefuses.has(capability)) {
		const refusal = await dispatch.blockedSendRefusal(memberID, String(body.conversationID ?? ''), actor);
		if (refusal) return refusal;
	}
	if (capability === sendCapability) {
		const sent = await dispatch.askChatd(sendCapability, { ...body, actor });
		if (sent.status < 300) {
			dispatch.messageArrived(String(body.conversationID ?? ''), messageIDOf(sent.body));
		}
		return sent;
	}
	if (capability === readMarkCapability) {
		const marked = await dispatch.askChatd(readMarkCapability, { ...body, actor });
		if (marked.status < 300) dispatch.conversationRead(memberID, body);
		return marked;
	}
	if (capability === readMarkAllCapability) {
		const marked = await dispatch.askChatd(readMarkAllCapability, { ...body, actor });
		if (marked.status >= 300) return marked;
		for (const conversationID of conversationIDsMarkedRead(marked.body)) dispatch.conversationRead(memberID, { conversationID });
		return marked;
	}
	if (capability === channelCreateCapability) {
		const created = await dispatch.askChatd(channelCreateCapability, { ...body, actor });
		const channelID = createdChannelIDOf(created);
		if (channelID) void seatAdministratorsInCreatedChannel(administratorSeatingFor(dispatch, memberID), channelID);
		return created;
	}
	if (capability === channelOwnerAddCapability) {
		const added = await dispatch.askChatd(channelOwnerAddCapability, { ...body, actor });
		const seated = seatedOwnerOf(body, added);
		if (seated) await dispatch.muteSeatedOwner(seated);
		return added;
	}
	if (capability === prepareMediaCapability) return dispatch.transfer.prepareMedia(memberID, actor, body);
	if (capability === uploadMediaCapability) {
		const requesterEmail = await dispatch.emailOfMember(memberID);
		if (!requesterEmail) return noAddressRefusal();
		return dispatch.transfer.takeUploadIntoMessenger(memberID, actor, requesterEmail, body);
	}
	return dispatch.askChatd(capability, { ...body, actor });
}

function messageIDOf(body: unknown): string {
	const id = (body as { id?: unknown } | null)?.id;
	return typeof id === 'string' ? id : '';
}

async function serveRegistration(
	dispatch: Dispatch,
	capability: string,
	body: Record<string, unknown>,
	memberID: string
): Promise<{ status: number; body: unknown }> {
	const answer = await dispatch.askChatd(capability, body);
	if (answer.status >= 300) return answer;
	if (capability !== issueCapability) return answer;

	const issued = issuedAccountOf(answer.body);
	if (!issued) return { status: 502, body: { error: 'the messenger issued nothing usable' } };
	await dispatch.connectMessengerAccount(memberID, issued);
	return { status: 200, body: { externalID: issued.externalID, name: issued.name } };
}

function issuedAccountOf(body: unknown): ConnectedAccount | null {
	const issued = body as
		| {
				credential?: { kind?: unknown; secret?: unknown };
				identity?: { externalID?: unknown; name?: unknown };
		  }
		| null;
	const kind = issued?.credential?.kind;
	const secret = issued?.credential?.secret;
	const externalID = issued?.identity?.externalID;
	if (typeof kind !== 'string' || kind === '') return null;
	if (typeof secret !== 'string' || typeof externalID !== 'string') return null;
	const name = issued?.identity?.name;
	return { kind, externalID, name: typeof name === 'string' ? name : '', secret };
}

async function serveMail(
	dispatch: Dispatch,
	operation: string,
	body: Record<string, unknown>,
	memberID: string
): Promise<{ status: number; body: unknown }> {
	if (operation === 'test') {
		dispatch.invalidateMailAccount(memberID);
	}
	const account = await dispatch.mailAccountOf(memberID);
	if (!account) {
		return { status: 409, body: { error: 'this member has connected no mail account' } };
	}
	const answered = await dispatch.askMaild(operation, { ...body, account, memberID });
	if (shouldInvalidateMailAccount(answered)) {
		dispatch.invalidateMailAccount(memberID);
	}
	return answered;
}

async function serveMailAttachmentDownload(dispatch: Dispatch, body: Record<string, unknown>, memberID: string): Promise<Answered> {
	const requesterEmail = await dispatch.emailOfMember(memberID);
	if (!requesterEmail) return noAddressRefusal();
	return dispatch.transfer.prepareMailAttachment(memberID, requesterEmail, body);
}

function shouldInvalidateMailAccount(answer: Answered): boolean {
	return answer.status === 401 || answer.status === 403 || answer.status === 409 || answer.status === 502;
}

export function tellCallOf(body: Record<string, unknown>): AdmindCall | null {
	const recipientEmail = oneHeaderLine(body.recipientEmail).toLowerCase();
	const message = typeof body.message === 'string' ? body.message.trim() : '';
	if (!recipientEmail || !message) return null;
	return {
		method: 'POST',
		url: `${admindHost}${tellPath}`,
		requester: recipientEmail,
		contentType: 'application/json',
		body: JSON.stringify({ recipientEmail, message })
	};
}

function administratorSeatingFor(dispatch: Dispatch, memberID: string) {
	return {
		emailOf: () => dispatch.emailOfMember(memberID),
		ask: (requesterEmail: string, channelID: string) =>
			dispatch.askAdmindAsRequester({
				method: 'POST',
				url: `${admindHost}${seatAdministratorsPath}`,
				requester: requesterEmail,
				contentType: 'application/json',
				body: JSON.stringify({ channelID })
			})
	};
}

function channelArchiveAskingFor(dispatch: Dispatch, memberID: string) {
	const call = { url: `${admindHost}${channelArchivePath}`, contentType: 'application/json' };
	return {
		emailOf: () => dispatch.emailOfMember(memberID),
		read: (requesterEmail: string) => dispatch.askAdmindAsRequester({ ...call, method: 'GET', requester: requesterEmail }),
		change: (requesterEmail: string, channelID: string, action: ChannelArchiveAction) =>
			dispatch.askAdmindAsRequester({ ...call, method: 'POST', requester: requesterEmail, body: JSON.stringify({ channelID, action }) })
	};
}

export async function serveTelling(
	dispatch: Dispatch,
	body: Record<string, unknown>
): Promise<{ status: number; body: unknown }> {
	const call = tellCallOf(body);
	if (!call) {
		return { status: 400, body: { error: 'a telling names a recipient and carries a message' } };
	}
	return dispatch.askAdmindAsRequester(call);
}

export async function servePublicAPIRequest(
	dispatch: Dispatch,
	body: Record<string, unknown>
): Promise<{ status: number; body: unknown }> {
	const request = publicAPIRequestOf(body);
	if (!request) {
		return { status: 400, body: { error: 'that is not a public API request the plane resolved' } };
	}
	return dispatch.askAdmindAPI(request);
}

const apiInboxDirectory = 'inbox/api';

export function publicAPIFileOf(body: Record<string, unknown>): UploadedFile | null {
	const requester = oneHeaderLine(body.requester);
	const permission = oneHeaderLine(body.permission);
	const object = typeof body.object === 'string' ? body.object.trim() : '';
	const filename = typeof body.filename === 'string' ? leafNameOf(body.filename) : '';
	if (!requester || !permission || !object || !filename) return null;
	return { requester, permission, object, filename };
}

export async function servePublicAPIFile(
	dispatch: Dispatch,
	body: Record<string, unknown>
): Promise<{ status: number; body: unknown }> {
	const uploaded = publicAPIFileOf(body);
	if (!uploaded) return { status: 400, body: { error: 'a file names who asked, the object it was uploaded to and a name it can be kept under' } };

	const home = await personalHomeOf(dispatch, uploaded);
	if (!home) return { status: 409, body: { error: 'this address has no home in the workspace' } };

	const path = `${home}/${apiInboxDirectory}/${leafNameOf(uploaded.object)}/${uploaded.filename}`;
	return answeredUnlessTheTransferFailed(async () => ({ status: 200, body: { file: await dispatch.transfer.writeUploadIntoWorkspace(uploaded, path) } }));
}

export async function servePublicAPIPicture(dispatch: Dispatch, body: Record<string, unknown>): Promise<Answered> {
	const memberID = oneHeaderLine(body.memberID);
	const object = oneHeaderLine(body.object);
	if (!memberID || !object) return { status: 400, body: { error: 'a picture names whose it is and the object it was uploaded to' } };
	const actor = await dispatch.messengerCredentialOf(memberID);
	if (!actor) return noMessengerAccount();
	const requesterEmail = await dispatch.emailOfMember(memberID);
	if (!requesterEmail) return noAddressRefusal();
	return answeredUnlessTheTransferFailed(async () => {
		const { address } = await dispatch.transfer.keepInTheMessenger(requesterEmail, object, actor);
		return dispatch.askChatd(setPictureCapability, { actor, mediaURL: address });
	});
}

export async function serveWebhookAllowance(dispatch: Dispatch, body: Record<string, unknown>): Promise<Answered> {
	const memberID = oneHeaderLine(body.memberID);
	const channelID = oneHeaderLine(body.channelID);
	if (!memberID || !channelID) return { status: 400, body: { error: 'letting webhooks in names who asks and the channel' } };
	return serveCallForMember(dispatch, { callID: '', capability: webhooksAllowCapability, body: { conversationID: channelID } }, memberID);
}

async function answeredUnlessTheTransferFailed(answering: () => Promise<Answered>): Promise<Answered> {
	try {
		return await answering();
	} catch (failure) {
		if (failure instanceof TransferFailed) return { status: failure.status, body: { error: failure.message } };
		throw failure;
	}
}

async function personalHomeOf(dispatch: Dispatch, { requester, permission }: UploadedFile): Promise<string | null> {
	const call = workspaceCallOf(workspaceRootsCapability, {}, requester);
	if (!call) return null;
	const answer = await dispatch.askAdmindAsRequester({ ...call, permission });
	if (answer.status !== 200) return null;
	const roots = (answer.body as { roots?: unknown } | null)?.roots;
	if (!Array.isArray(roots)) return null;
	const home = roots.find((root) => (root as { kind?: unknown }).kind === 'personal') as
		| { agentPath?: unknown }
		| undefined;
	const agentPath = typeof home?.agentPath === 'string' ? home.agentPath.replace(/\/+$/, '') : '';
	return agentPath.startsWith('/workspace/') ? agentPath : null;
}

async function serveWorkspace(
	dispatch: Dispatch,
	capability: string,
	body: Record<string, unknown>,
	memberID: string
): Promise<{ status: number; body: unknown }> {
	const requesterEmail = await dispatch.emailOfMember(memberID);
	if (!requesterEmail) return noAddressRefusal();
	if (capability === downloadFileCapability) return dispatch.transfer.prepareWorkspaceFile(memberID, requesterEmail, body);
	if (capability === uploadFileCapability) return dispatch.transfer.takeUploadIntoWorkspace(memberID, requesterEmail, body);
	const call = workspaceCallOf(capability, body, requesterEmail);
	if (!call) return { status: 404, body: { error: `the app has nothing called ${capability}` } };
	return dispatch.askAdmindAsRequester(call);
}

function noAddressRefusal(): Answered {
	return { status: 409, body: { error: 'this member has no address the workspace knows' } };
}

export const workspaceCapabilityPaths: Record<string, string> = {
	'person.memory.facts': '/memory/api/facts',
	'person.memory.recall': '/memory/api/recall',
	'person.memory.schedules': '/memory/api/schedules',
	'person.skills.list': '/skills/api',
	[workspaceRootsCapability]: '/files/api/roots',
	'person.files.list': '/files/api/list',
	'person.runs.list': '/runs/api',
	'person.runs.detail': '/runs/api/detail',
	'person.runs.llm_call': '/runs/api/llm-call',
	'person.runs.turn_input': '/runs/api/turn-input',
	'person.runs.inbound': '/runs/api/inbound',
	'person.buzz.claim': '/agent/api/buzz-claim',
	'person.buzz.relay': '/agent/api/buzz-relay-config',
	'person.persona.user': '/persona/api/user',
	'person.persona.identity': '/persona/api/identity',
	'person.agent_learning.skills.list': '/agent-learning/api/skills?includeRetired=true',
	'person.agent_learning.skills.get': '/agent-learning/api/skills',
	'person.agent_learning.settings.get': '/agent-learning/api/settings',
	'person.agent_learning.soul.get': '/agent-learning/api/soul',
	'person.agent_learning.soul.history': '/agent-learning/api/soul/history'
};

export const workspaceWriteCapabilityPaths: Record<string, string> = {
	'person.memory.facts.forget': '/memory/api/facts/forget',
	'person.runs.approve': '/runs/api/approve',
	'person.runs.retry': '/runs/api/retry',
	'person.memory.schedule_cancel': '/memory/api/schedules/cancel',
	'person.memory.schedule_delete': '/memory/api/schedules/delete',
	'person.memory.schedule_update': '/memory/api/schedules/update',
	'person.persona.user.update': '/persona/api/user',
	'person.persona.identity.update': '/persona/api/identity',
	'person.agent_learning.settings.update': '/agent-learning/api/settings',
	'person.agent_learning.soul.update': '/agent-learning/api/soul',
	'person.agent_learning.skills.action': '/agent-learning/api/skills/action'
};

export function workspaceCallOf(
	capability: string,
	body: Record<string, unknown>,
	requester: string
): AdmindCall | null {
	const writePath = workspaceWriteCapabilityPaths[capability];
	if (writePath) {
		const { actor: _actor, ...written } = body;
		const actionPath = capability === 'person.agent_learning.skills.action' && (body.action === 'protect' || body.action === 'retire' || body.action === 'restore') ? `/agent-learning/api/skills/${body.action}` : writePath;
		return {
			method: 'POST',
			url: `${admindHost}${actionPath}`,
			requester,
			contentType: 'application/json',
			body: JSON.stringify(written)
		};
	}
	const path = workspaceCapabilityPaths[capability];
	if (!path) return null;
	const query = new URLSearchParams();
	for (const [name, value] of Object.entries(body)) {
		if (name === 'actor' || value === undefined || value === null) continue;
		query.set(name, String(value));
	}
	const asked = query.toString() ? `${path}?${query}` : path;
	return { method: 'GET', url: `${admindHost}${asked}`, requester };
}
