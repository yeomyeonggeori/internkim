//   bun run host/relay/relay.ts

import { createClient } from '@supabase/supabase-js';
import { readLinkPreview, type LinkPreview } from './link-preview';
import {
	keepInTheMessenger,
	keepWorkspaceFileInTheMessenger,
	prepareMailAttachment,
	prepareMedia,
	prepareWorkspaceFile,
	takeUploadIntoMessenger,
	takeUploadIntoWorkspace,
	writeUploadIntoWorkspace,
	type ActorCredential,
	type FileTransferDependencies,
	type UploadedFile,
	type WorkspaceFile
} from './file-transfer';
import { lenderAt, lentSourcesPath, servedLentSource, serveFileSending } from './file-sends';
import { serveToolFile } from './tool-files';
import type { StoreAccess } from '../../web/src/lib/file-store/store';
import type { RangedSource } from './transfer-store';
import { HeldAsks } from './held-asks';
import { notificationPicturePathOf, type NotificationPictureSources } from './notification-picture';
import { largestPictureBytes } from './answer-size';
import { positiveNumberSetting } from './settings';
import { keepHostSession, letGoUnlessStillHolding, type HostSession } from './host-session';
import {
	answerBodyOf,
	askAdmind,
	browserScreenURL,
	defaultAdmindSocketPath,
	forwardToAdmind,
	forwardToAdmindAPI,
	forwardToChatd,
	mailAttachmentFileURL,
	workspaceCallOf,
	workspaceDownloadURL,
	mediaHeldURL,
	mediaNamedURL,
	serveCallForMember,
	workspaceFileURL,
	type AdmindCall,
	type ConnectedAccount,
	type PublicAPIRequest
} from './forward';
import { notifyRequestOf, readArrivedMessage, type ArrivedMessage } from './arrived';
import { arrivalTeller, type ShownArrival } from './arrival-telling';
import { changeTeller, changesPath, deliveredChangeKinds, readChange } from './changes';
import { connectToGateway, type GatewayConnection } from './gateway-socket';
import { MessengerRelay } from './messenger-calls';
import { buzzPlatform } from './messenger-platform';
import { FileCopies } from './file-copies';
import { fileRecordOf } from './file-record';
import { confirmingKeptAttachments, diskQuestionOf, keptAttachmentRecordOf } from './kept-attachments';
import { CredentialCache } from './credential-cache';
import { createHostCredentialReader } from './host-credential';
import { LookupCache } from './lookup-cache';
import { BlueclawACPClient, defaultBlueclawACPSocketPath } from './acp-session';
import { RecordCatalogs, ticketOf } from './record-catalog';
import { displayNameForRequester, readInboundMessage } from './inbound-message';
import { InboundQueue } from './inbound-queue';
import { InboundTurns } from './inbound-turn';
import { SessionBindingStore } from './session-binding-store';
import { agentFilePoster, conversationDeleter, conversationEditor, conversationPoster, replyThreadOf } from './conversation-post';
import type { WorkWatcher } from './tool-progress';
import { saidEventKind, workingEventKind } from '../../web/src/lib/messenger/agent-work';
import { messageArrivedEventKind } from '../../web/src/lib/company-event';
import { ArrivalWatchers, activeMemberIDsOf, arrivalsPath, keepWatchingArrivals } from './arrival-watchers';
import { activeMemberIDOfEmail } from './member-of-email';
import { readTyping, typingPath, typingTeller } from './typing';
import { mailChangedDoor, mailChangedPath } from './mail-changed';
import { readWithdrawal, withdrawalsPath, withdrawalTeller, WithdrawnMessages } from './withdrawn';
import {
	attachmentsPath,
	countingNamedAttachments,
	messengerNamesOf,
	namedAttachmentsRecordOf,
	namingRecordOf,
	readAttachmentNaming
} from './attachment-naming';
import { readClearingQuietMilliseconds, readClearingTeller } from './read-clearing';
import { requestedReadPath, serveRequestedRead, type RequestedReadDependencies } from './requested-read';
import { fetchWhenChatdListens, untilChatdTakesMessages } from './chatd-reach';
import { seatedOwnerDoor, seatedOwnerMuter, seatedOwnersPath } from './seated-owner';
import { blockedSendRefuser } from './blocked-send';
import { asAHostService, carriesTheHostServiceToken, hostServiceToken } from './host-service-token';
import { BrowserHandoffs, handoffEndingPath, handoffsPath, waitingHandoffsPath } from './browser-handoff';
import { BrowserScreens, type AskAboutBrowser } from './browser-screens';
import { LocalScreens, localScreensPath } from './local-screens';
import { WatchedScreens } from './watched-screens';
import { desktopWorkForwarder, desktopWorkPath, type DesktopWorkRoute } from './desktop-work';


const hostCredential = createHostCredentialReader();
const projectURL = required('SUPABASE_URL');
const publishableKey = required('SUPABASE_PUBLISHABLE_KEY');
await hostCredential();
const chatdBaseURL = process.env.CHATD_BASE_URL ?? 'http://127.0.0.1:18090';
const arrivalsPort = positiveNumberSetting('ARRIVALS_PORT', process.env.ARRIVALS_PORT, 18091);
const maildBaseURL = process.env.MAILD_BASE_URL ?? 'http://127.0.0.1:18092';
const messengerRelayURL = process.env.MESSENGER_RELAY_URL ?? 'ws://127.0.0.1:3000';
const admindBaseURL = process.env.ADMIND_BASE_URL ?? 'http://127.0.0.1:18080';
const admindSocketPath = process.env.ADMIND_SOCKET_PATH ?? defaultAdmindSocketPath;
const blueclawACPSocketPath = process.env.BLUECLAW_ACP_SOCKET_PATH ?? defaultBlueclawACPSocketPath;
const workspaceRootPath = process.env.WORKSPACE_ROOT_PATH ?? '/workspace';
const relayStateDirectory = process.env.RELAY_STATE_DIR ?? '/var/lib/internkim/relay';
const appURL = required('INTERNKIM_APP_URL');
const messengerPlatform = required('MESSENGER_PLATFORM');


function required(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`set ${name}`);
	return value;
}

const hostSession = await keepHostSession({ credential: hostCredential, exchange: askForHostSession });
const client = createClient(projectURL, publishableKey, {
	accessToken: async () => hostSession.current().accessToken
});
const companyID = hostSession.current().companyID;
console.log(`acting as the host of company ${companyID}`);

setInterval(() => void keepGoing('session', keepServingWithAFreshSession), 60_000);


const gatewayURL = process.env.GATEWAY_URL?.trim() || undefined;

function openGatewayConnection(): GatewayConnection | null {
	const serverKey = process.env.GATEWAY_SERVER_KEY?.trim();
	if (!gatewayURL) return null;

	return connectToGateway({
		gatewayURL,
		companyID,
		...(serverKey ? { serverKey } : { hostAccessToken: freshHostAccessToken }),
		dispatch,
		messengerRelayURL,
		deliveredEventKinds: deliveredChangeKinds
	});
}

async function freshHostAccessToken(): Promise<string> {
	await keepSessionFresh();
	return hostSession.current().accessToken;
}

let gateway: GatewayConnection | null = null;

function tellBrowsers(conversationID: string, messageID: string): void {
	showArrival({ conversationID, messageID });
}

function showArrival(shown: ShownArrival, audienceMemberIDs?: string[]): void {
	if (!shown.conversationID) return;
	gateway?.deliver({ kind: messageArrivedEventKind, ...shown }, audienceMemberIDs);
}

const workShownToBrowsers: WorkWatcher = {
	working: (addressing, work) =>
		gateway?.deliver({ kind: workingEventKind, conversationID: addressing.conversationID, work: { threadID: replyThreadOf(addressing), ...work } }),
	said: (addressing, said) =>
		gateway?.deliver({ kind: saidEventKind, conversationID: addressing.conversationID, work: { threadID: replyThreadOf(addressing), ...said } })
};

const credentials = new CredentialCache(readMessengerCredential);

const arrivalWatchers = new ArrivalWatchers({
	activeMemberIDs: () => activeMemberIDsOf(client, companyID),
	credentialOf: (memberID) => credentials.credentialOf(memberID),
	forgetRefusedCredential: forgetRefusedMessengerCredential,
	askChatd: (capability, body) => dispatch.askChatd(capability, body),
	arrivalsURL: `http://127.0.0.1:${arrivalsPort}${arrivalsPath}`,
	typingURL: `http://127.0.0.1:${arrivalsPort}${typingPath}`,
	withdrawalsURL: `http://127.0.0.1:${arrivalsPort}${withdrawalsPath}`,
	attachmentsURL: `http://127.0.0.1:${arrivalsPort}${attachmentsPath}`,
	changesURL: `http://127.0.0.1:${arrivalsPort}${changesPath}`,
	report: (line) => console.log(line),
	now: () => Date.now()
});

function forgetRefusedMessengerCredential(memberID: string): void {
	console.log(`the messenger refused the credential held for member ${memberID}; reading it again from the record`);
	credentials.forget(memberID);
}

async function credentialOfMemberActedFor(memberID: string): Promise<{ kind: string; secret: string } | null> {
	const credential = await credentials.credentialForAction(memberID);
	if (credential) void arrivalWatchers.watchOnceTheyAct(memberID, credential);
	return credential;
}

async function readMessengerCredential(memberID: string): Promise<{ kind: string; secret: string } | null> {
	const kind = await messengerCredentialKind();
	const held = await askTheRecord<{ credential?: { kind: string; secret: string } | null }>(
		'GET',
		`/api/agent/messenger-credential?memberID=${encodeURIComponent(memberID)}&kind=${encodeURIComponent(kind)}`
	);
	if (!held.credential) return null;
	return { kind: held.credential.kind, secret: held.credential.secret };
}

const hostAccess: StoreAccess = { projectURL, apiKey: publishableKey, accessToken: freshHostAccessToken };

const memberSessions = new Map<string, Promise<{ accessToken: string; expiresAt: number }>>();

async function memberAccessToken(requesterEmail: string): Promise<string> {
	const held = await memberSessions.get(requesterEmail)?.catch(() => undefined);
	if (held && held.expiresAt - Math.floor(Date.now() / 1000) > 300) return held.accessToken;
	const asking = askForMemberSession(requesterEmail);
	memberSessions.set(requesterEmail, asking);
	return (await asking).accessToken;
}

const copies = new FileCopies({
	companyID,
	access: hostAccess,
	record: fileRecordOf(client),
	report: (line) => console.log(line)
});

const keptAttachmentsConfirmedEveryMilliseconds = 60 * 60_000;
const confirmKeptAttachments = confirmingKeptAttachments(
	keptAttachmentRecordOf(client),
	diskQuestionOf((body) => askAdmind(admindSocketPath, { method: 'POST', url: mediaHeldURL, requester: '', contentType: 'application/json', body })),
	(line) => console.log(`kept attachments: ${line}`)
);
setTimeout(() => void confirmKeptAttachments(), 60_000);
setInterval(() => void confirmKeptAttachments(), keptAttachmentsConfirmedEveryMilliseconds);

const namedAttachmentsCountedEveryMilliseconds = 24 * 60 * 60_000;
const countNamedAttachments = countingNamedAttachments(
	namedAttachmentsRecordOf(client),
	messengerNamesOf(() => askAdmind(admindSocketPath, { method: 'GET', url: mediaNamedURL, requester: '' })),
	(line) => console.log(`named attachments: ${line}`)
);
setTimeout(() => void countNamedAttachments(), 5 * 60_000);
setInterval(() => void countNamedAttachments(), namedAttachmentsCountedEveryMilliseconds);

async function mediaReaderOf(requesterKey: string, mediaURL: string): Promise<RangedSource | null> {
	const memberID = requesterKey ? await memberIDOf(requesterKey) : null;
	const actor = memberID ? await credentials.credentialForAction(memberID) : null;
	if (!actor) return null;
	return (rangeHeader) => readMediaRange(actor, mediaURL, rangeHeader);
}

function readMediaRange(actor: ActorCredential, mediaURL: string, rangeHeader: string): Promise<Response> {
	return askChatdRaw('person.media.read', { actor, mediaURL, range: rangeHeader });
}

const lentSources = new Map<string, RangedSource>();

const fileTransfer: FileTransferDependencies = {
	companyID,
	hostAccess,
	memberAccess: (requesterEmail) => ({
		projectURL,
		apiKey: publishableKey,
		accessToken: () => memberAccessToken(requesterEmail)
	}),
	asks: new HeldAsks(),
	copies,
	digestsRead: new Map(),
	readMediaRange,
	messengerCredentialOfRequester: async (requesterEmail) => {
		const memberID = await activeMemberIDOfEmail(client, companyID, requesterEmail);
		return memberID ? credentialOfMemberActedFor(memberID) : null;
	},
	uploadMedia: (sourceURL, contentType, actor) =>
		actor
			? dispatch.askChatd('person.media.upload', { actor, sourceURL, contentType })
			: dispatch.askChatd('agent.media.upload', { sourceURL, contentType }),
	lendToTheMessenger: lenderAt(`http://127.0.0.1:${arrivalsPort}`, lentSources),
	listWorkspaceDirectory: (requesterEmail, directoryPath) => {
		const call = workspaceCallOf('person.files.list', { path: directoryPath }, requesterEmail);
		if (!call) throw new Error('the relay lost its own route to a workspace listing');
		return forwardToAdmind(admindSocketPath, call);
	},
	readWorkspaceRange: (requesterEmail, path, rangeHeader) =>
		askAdmind(admindSocketPath, { method: 'GET', url: workspaceDownloadURL(path), requester: requesterEmail, range: rangeHeader }),
	readMailAttachment: (requesterEmail, attachment) =>
		askAdmind(admindSocketPath, { method: 'GET', url: mailAttachmentFileURL(attachment), requester: requesterEmail }),
	writeWorkspaceFile: async (write, body) => {
		const response = await askAdmind(admindSocketPath, {
			method: 'PUT',
			url: workspaceFileURL(write.path),
			requester: write.requester,
			permission: write.permission,
			contentType: 'application/octet-stream',
			body
		});
		return { status: response.status, body: await answerBodyOf(response) };
	},
	report: (line) => console.log(`transfer: ${line}`)
};

function askChatdRaw(capability: string, body: Record<string, unknown>): Promise<Response> {
	const url = `${chatdBaseURL}/v1/platform/${encodeURIComponent(messengerPlatform)}/${encodeURIComponent(capability)}`;
	return fetchWhenChatdListens(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

const messenger = new MessengerRelay(messengerRelayURL.replace(/^ws/, 'http'), {
	companyID,
	access: hostAccess,
	copies,
	readerOf: mediaReaderOf
});

const readClearing = readClearingTeller({
	askTheProject: (request) => askTheProject('clear-read-notifications', request),
	memberIDsOf,
	report: (line) => console.error(line),
	quietMilliseconds: readClearingQuietMilliseconds,
	schedule: (run, milliseconds) => {
		const timer = setTimeout(run, milliseconds);
		return () => clearTimeout(timer);
	}
});

const memberEmails = new LookupCache<string | null>(
	async (memberID) => {
		const member = await client
			.from('member')
			.select('email')
			.eq('id', memberID)
			.maybeSingle<{ email: string | null }>();
		if (member.error) throw new Error(member.error.message);
		return member.data?.email ?? null;
	},
	{ ttlMilliseconds: 60_000, maxEntries: 1024 }
);

const mailAccounts = new LookupCache<Record<string, unknown> | null>(
	async (memberID) => {
		const held = await askTheRecord<{ account?: Record<string, unknown> | null }>(
			'GET',
			`/api/agent/mail-account?memberID=${encodeURIComponent(memberID)}`
		);
		return held.account ?? null;
	},
	{ ttlMilliseconds: 30_000, maxEntries: 1024, shouldCache: (account) => account !== null }
);

const blockCounterparts = new LookupCache<Set<string>>(
	async (memberID) => {
		const held = await askTheRecord<{ memberIDs?: string[] }>(
			'POST',
			'/api/agent/member-blocks',
			{ memberID },
			AbortSignal.timeout(5_000)
		);
		return new Set(held.memberIDs ?? []);
	},
	{ ttlMilliseconds: 5_000, maxEntries: 1024 }
);

const muteSeatedOwner = seatedOwnerMuter({
	memberIDOf,
	muteFor: async (memberID: string, conversationID: string) => {
		await askTheRecord('POST', '/api/agent/conversation-mute', { memberID, conversationID });
	}
});

const muteTheSeatedOwnerNamed = seatedOwnerDoor(muteSeatedOwner);

const dispatch = {
	messageArrived: tellBrowsers,
	conversationRead: (memberID: string, body: Record<string, unknown>) => readClearing.read(memberID, body),
	serveAsset: asset,
	serveMessenger: (capability: string, body: Record<string, unknown>) => messenger.serve(capability, body),
	askChatd: (capability: string, body: Record<string, unknown>, largestBytes?: number) =>
		forwardToChatd(chatdBaseURL, messengerPlatform, capability, body, largestBytes ?? largestPictureBytes),
	transfer: {
		prepareMedia: (memberID: string, actor: ActorCredential, body: Record<string, unknown>) =>
			prepareMedia(fileTransfer, memberID, actor, body),
		takeUploadIntoMessenger: (memberID: string, actor: ActorCredential, requesterEmail: string, body: Record<string, unknown>) =>
			takeUploadIntoMessenger(fileTransfer, memberID, actor, requesterEmail, body),
		prepareWorkspaceFile: (memberID: string, requesterEmail: string, body: Record<string, unknown>) =>
			prepareWorkspaceFile(fileTransfer, memberID, requesterEmail, body),
		takeUploadIntoWorkspace: (memberID: string, requesterEmail: string, body: Record<string, unknown>) =>
			takeUploadIntoWorkspace(fileTransfer, memberID, requesterEmail, body),
		keepInTheMessenger: (requesterEmail: string, object: string, actor: ActorCredential) =>
			keepInTheMessenger(fileTransfer, requesterEmail, object, { actor }),
		prepareMailAttachment: (memberID: string, requesterEmail: string, body: Record<string, unknown>) =>
			prepareMailAttachment(fileTransfer, memberID, requesterEmail, body),
		writeUploadIntoWorkspace: (uploaded: UploadedFile, path: string) => writeUploadIntoWorkspace(fileTransfer, uploaded, path)
	},
	askMaild: async (operation: string, body: Record<string, unknown>) => {
		const response = await fetch(
			`${maildBaseURL}/v1/mail/${encodeURIComponent(operation)}`,
			await asAHostService({
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			})
		);
		return { status: response.status, body: await answerBodyOf(response) };
	},
	mailAccountOf: (memberID: string) => mailAccounts.get(memberID),
	invalidateMailAccount: (memberID: string) => mailAccounts.forget(memberID),
	askAdmindAPI: (request: PublicAPIRequest) => forwardToAdmindAPI(admindSocketPath, request),
	askAdmindAsRequester: (call: AdmindCall) => forwardToAdmind(admindSocketPath, call),
	tellAdmindTheDirectoryChanged,
	emailOfMember: (memberID: string) => memberEmails.get(memberID),
	messengerCredentialOf: credentialOfMemberActedFor,
	forgetRefusedMessengerCredential,
	connectMessengerAccount: async (memberID: string, account: ConnectedAccount) => {
		await askTheRecord('POST', '/api/agent/messenger-account', {
			platform: messengerPlatform,
			memberID,
			...account
		});
		credentials.forget(memberID);
	},
	serveBrowserHandoff: (capability: string, body: Record<string, unknown>, memberID: string) =>
		browserHandoffs.serve(capability, body, memberID),
	serveBrowserScreen: (capability: string, memberID: string) => watchedScreens.serve(capability, memberID),
	muteSeatedOwner,
	blockedSendRefusal: blockedSendRefuser({
		counterpartsOf: (memberID: string) => blockCounterparts.get(memberID),
		askChatd: (capability: string, body: Record<string, unknown>) =>
			forwardToChatd(chatdBaseURL, messengerPlatform, capability, body, largestPictureBytes),
		memberIDsOf
	})
};

await letGoUnlessThisComputerStillHolds();

let credentialKindAsked: Promise<string> | undefined;

async function messengerCredentialKind(): Promise<string> {
	const asking = credentialKindAsked ?? askWhichCredentialTheMessengerNeeds();
	credentialKindAsked = asking;
	asking.then((kind) => void healMessengerProjection(kind)).catch(() => {
		if (credentialKindAsked === asking) credentialKindAsked = undefined;
	});
	return asking;
}

// The account on the member row is a projection of the issued credential, and a
// credential issued before the projection existed leaves the row behind. The
// record heals the projection whenever this relay learns which credential its
// messenger issues: at boot when the messenger is up, or at first use after.
let isProjectionHealed = false;

async function healMessengerProjection(kind: string): Promise<void> {
	if (isProjectionHealed) return;
	isProjectionHealed = true;
	try {
		const healed = await askTheRecord<{ reconciled?: string[] }>('POST', '/api/agent/messenger-accounts-reconcile', {
			platform: messengerPlatform,
			kind
		});
		if (healed.reconciled?.length) {
			console.log(`messenger accounts reconciled for ${healed.reconciled.length} member(s)`);
		}
	} catch (thrown) {
		isProjectionHealed = false;
		console.log(`messenger account reconcile failed: ${String(thrown)}`);
	}
}

void messengerCredentialKind().catch(() => {});

async function askWhichCredentialTheMessengerNeeds(): Promise<string> {
	const answer = await dispatch.askChatd('person.credential.requirement', {});
	const named = (answer.body as { credentialKind?: unknown } | null)?.credentialKind;
	if (typeof named !== 'string' || named === '') {
		throw new Error(`${messengerPlatform} did not name the credential it needs`);
	}
	return named;
}

async function asset(capability: string, body: Record<string, unknown>): Promise<unknown> {
	if (capability === 'asset.link') return previewOf(String(body.url ?? ''));
	throw new Error(`the app has nothing called ${capability}`);
}

const linkPreviews = new Map<string, LinkPreview | null>();

async function previewOf(link: string): Promise<LinkPreview | null> {
	if (!linkPreviews.has(link)) {
		linkPreviews.set(link, await readLinkPreview(link).catch(() => null));
	}
	return linkPreviews.get(link) ?? null;
}

async function tellThoseAddressed(arrived: ArrivedMessage): Promise<number> {
	if (arrived.recipientExternalIDs.length === 0) return 0;
	await readClearing.arrived(arrived.conversationID, arrived.recipientExternalIDs);
	const [authorName, messagePicturePath] = await Promise.all([
		authorNameOf(arrived),
		notificationPicturePathOf(arrived, notificationPictureSources)
	]);
	const spoken = await askTheProject<{ told?: number }>(
		'notify',
		notifyRequestOf(
			arrived,
			authorName,
			messengerPlatform,
			withdrawnMessages.in(arrived.conversationID),
			messagePicturePath
		)
	);
	return spoken.told ?? 0;
}

const tellArrival = arrivalTeller({
	memberIDsOf,
	tellBrowsers: showArrival,
	tellThoseAddressed,
	report: (line) => console.error(line)
});

const notificationPictureSources: NotificationPictureSources = {
	keptCopyOf: (digest) => copies.keptCopyOf(digest),
	report: (line) => console.log(line)
};

const withdrawnMessages = new WithdrawnMessages();

const tellWithdrawalTo = withdrawalTeller({
	withdrawn: withdrawnMessages,
	platform: messengerPlatform,
	askTheProject: (request) => askTheProject('withdraw-notification', request)
});

async function tellWithdrawal(offered: unknown): Promise<Response> {
	const withdrawal = readWithdrawal(offered);
	if (!withdrawal) return new Response('that is not a message taken back', { status: 400 });
	const reached = await tellWithdrawalTo(withdrawal).catch((error) => {
		console.error('withdrawal not told:', error instanceof Error ? error.message : error);
		return 0;
	});
	return Response.json({ reached });
}

const namingRecord = namingRecordOf(client);

async function recordNaming(offered: unknown): Promise<Response> {
	const naming = readAttachmentNaming(offered);
	if (!naming) return new Response('that names no message', { status: 400 });
	try {
		await namingRecord.name(naming);
	} catch (failure) {
		console.error('kept attachments:', failure instanceof Error ? failure.message : failure);
		return new Response('the record did not take what the message names', { status: 503 });
	}
	return Response.json({ named: naming.digests.length });
}

async function memberIDOf(externalID: string): Promise<string | null> {
	const member = await client
		.from('member')
		.select('id')
		.eq('company_id', companyID)
		.eq(`messenger->>${messengerPlatform}`, externalID)
		.maybeSingle<{ id: string }>();
	if (member.error) throw new Error(member.error.message);
	return member.data?.id ?? null;
}

async function memberIDsOf(externalIDs: string[]): Promise<Map<string, string>> {
	const members = await client
		.from('member')
		.select(`id, externalID:messenger->>${messengerPlatform}`)
		.eq('company_id', companyID)
		.in(`messenger->>${messengerPlatform}`, externalIDs)
		.returns<{ id: string; externalID: string }[]>();
	if (members.error) throw new Error(members.error.message);
	return new Map(members.data.map((member) => [member.externalID, member.id]));
}

const tellTypingTo = typingTeller({
	memberIDsOf,
	deliver: (event, audienceMemberIDs) => gateway?.deliver(event, audienceMemberIDs),
	now: () => Date.now()
});

const tellMailChanged = mailChangedDoor((event, memberID) => gateway?.deliver(event, [memberID]));

const tellChangeTo = changeTeller({
	memberIDsOf,
	deliver: (event, audienceMemberIDs) => gateway?.deliver(event, audienceMemberIDs)
});

function tellChange(offered: unknown): Promise<Response> {
	return answerTelling(readChange(offered), tellChangeTo, 'a change');
}

function tellTyping(offered: unknown): Promise<Response> {
	return answerTelling(readTyping(offered), tellTypingTo, 'someone typing');
}

async function answerTelling<Heard>(heard: Heard | null, tell: (heard: Heard) => Promise<number>, subject: string): Promise<Response> {
	if (!heard) return new Response(`that is not ${subject}`, { status: 400 });
	const told = await tell(heard).catch((error) => {
		console.error(`${subject} not told:`, error instanceof Error ? error.message : error);
		return 0;
	});
	return Response.json({ told });
}

async function authorNameOf(arrived: ArrivedMessage): Promise<string> {
	if (arrived.authorName) return arrived.authorName;
	return nameOf(arrived.authorExternalID);
}

// A member of the company is named by the member row; anyone else the company
// deals with is named by its address book.
async function nameOf(externalID: string): Promise<string> {
	const member = await client
		.from('member')
		.select('name')
		.eq('company_id', companyID)
		.eq(`messenger->>${messengerPlatform}`, externalID)
		.maybeSingle<{ name: string | null }>();
	if (member.error) throw new Error(member.error.message);
	if (member.data?.name) return member.data.name;

	const contact = await client
		.from('contact')
		.select('name')
		.eq('company_id', companyID)
		.eq(`messenger->>${messengerPlatform}`, externalID)
		.maybeSingle<{ name: string | null }>();
	if (contact.error) throw new Error(contact.error.message);
	return contact.data?.name ?? '';
}

const recordCatalogs = new RecordCatalogs({
	appURL,
	loopbackURL: `http://127.0.0.1:${arrivalsPort}`,
	mintFor: (requesterEmail) => askForMemberSession(requesterEmail),
	externalServersURL: process.env.EXTERNAL_SERVERS_URL?.trim() || undefined,
	hostServiceToken: () => hostServiceToken(),
	report: (line) => console.log(`catalog: ${line}`)
});
type InboundMemberName = {
	name: string | null;
	company: { locale: string | null } | null;
};

async function inboundBodyWithDisplayName(offered: unknown): Promise<unknown> {
	const inbound = readInboundMessage(offered);
	if (!inbound) return offered;
	const member = await client
		.from('member')
		.select('name, company (locale)')
		.eq('company_id', companyID)
		.eq('email', inbound.requester.email)
		.maybeSingle<InboundMemberName>();
	if (member.error) throw new Error(member.error.message);
	if (!member.data?.name) return offered;
	const displayName = displayNameForRequester(
		member.data.name,
		member.data.company?.locale ?? '',
		inbound.addressing.responseLanguage ?? ''
	);
	if (!isRecord(offered)) return offered;
	const context = offered.context;
	if (!isRecord(context) || !isRecord(context.sender)) return offered;
	const sender = context.sender;
	return {
		...offered,
		context: { ...context, sender: { ...sender, name: displayName } }
	};
}

function isRecord(offered: unknown): offered is Record<string, unknown> {
	return typeof offered === 'object' && offered !== null;
}

const postToConversation = conversationPoster({
	askChatd: (capability, body) => dispatch.askChatd(capability, body),
	tellBrowsers,
	isWithdrawn: (conversationID, messageID) => withdrawnMessages.has(conversationID, messageID)
});

const editInConversation = conversationEditor({
	askChatd: (capability, body) => dispatch.askChatd(capability, body)
});

const deleteInConversation = conversationDeleter({
	askChatd: (capability, body) => dispatch.askChatd(capability, body)
});

const postFileToConversation = agentFilePoster({
	keepForTheMessenger: (requesterEmail, file) => keepWorkspaceFileInTheMessenger(fileTransfer, requesterEmail, file),
	postToConversation
});

const desktopWorkRoute: DesktopWorkRoute = { gatewayURL, companyID, hostAccessToken: freshHostAccessToken };

const localScreens = new LocalScreens(arrivalsPort);

const askAboutBrowser: AskAboutBrowser = (question, requester, asked = {}) =>
	forwardToAdmind(admindSocketPath, {
		method: 'POST',
		url: browserScreenURL(question),
		requester,
		contentType: 'application/json',
		body: JSON.stringify(asked)
	});

const browserScreens = new BrowserScreens({ gatewayURL, companyID, hostAccessToken: freshHostAccessToken, local: localScreens, ask: askAboutBrowser });

const watchedScreens = new WatchedScreens({
	ask: askAboutBrowser,
	openPage: (place, requesterEmail) => browserScreens.open(place, requesterEmail),
	deliver: (event, memberID) => gateway?.deliver(event, [memberID]),
	emailOfMember: (memberID) => dispatch.emailOfMember(memberID),
	report: (line) => console.log(`screen: ${line}`)
});

const browserHandoffs = new BrowserHandoffs({
	appURL,
	filePath: `${relayStateDirectory}/browser-handoffs.json`,
	openPage: (place, requesterEmail) => browserScreens.open(place, requesterEmail),
	deliver: (event, memberID) => gateway?.deliver(event, [memberID]),
	emailOfMember: (memberID) => dispatch.emailOfMember(memberID),
	whenEnded: (ended) => void blueclawClient.reportHandoffEnded(ended),
	report: (line) => console.log(`handoff: ${line}`)
});
await browserHandoffs.restore();

const forwardDesktopWork = desktopWorkForwarder(desktopWorkRoute);

const blueclawClient = new BlueclawACPClient({
	socketPath: blueclawACPSocketPath,
	workspaceRootPath,
	catalogFor: (requesterEmail, catalogTicket) => recordCatalogs.serversFor(requesterEmail, catalogTicket),
	postToConversation,
	postFileToConversation,
	editInConversation,
	deleteInConversation,
	sessions: new SessionBindingStore({
		filePath: `${relayStateDirectory}/sessions.json`,
		report: (line) => console.log(`sessions: ${line}`)
	}),
	work: workShownToBrowsers,
	postsProgressMessages: messengerPlatform !== buzzPlatform,
	handoffs: browserHandoffs,
	report: (line) => console.log(`acp: ${line}`)
});

const inboundTurns: InboundTurns = new InboundTurns({
	client: blueclawClient,
	queue: new InboundQueue({
		directoryPath: `${relayStateDirectory}/inbound`,
		report: (line) => console.log(`inbound: ${line}`)
	}),
	postToConversation,
	report: (line) => console.log(`acp: ${line}`)
});

await blueclawClient.restoreSessionBindings();

const requestedReads: RequestedReadDependencies = {
	memberIDOfEmail: (email) => activeMemberIDOfEmail(client, companyID, email),
	serveAsMember: (capability, body, memberID) => serveCallForMember(dispatch, { capability, body }, memberID)
};

async function keepInboundMessage(offered: unknown): Promise<Response> {
	const localizedOffered = await inboundBodyWithDisplayName(offered);
	const inbound = readInboundMessage(localizedOffered);
	if (!inbound) return new Response('that is not a message the agent can answer', { status: 400 });
	const isNew = await inboundTurns.keep(inbound.key, localizedOffered);
	tellBrowsers(inbound.addressing.conversationID, inbound.messageID);
	return Response.json({ queued: isNew, key: inbound.key }, { status: 202 });
}

Bun.serve({
	hostname: '127.0.0.1',
	port: arrivalsPort,
	websocket: localScreens.websocket,
	fetch: async (request, server) => {
		const pathname = new URL(request.url).pathname;
		if (pathname.startsWith(localScreensPath)) return localScreens.upgrade(request, server);
		if (pathname.startsWith(lentSourcesPath) && request.method === 'GET') return servedLentSource(lentSources, pathname, request);
		if (pathname.startsWith(`${handoffsPath}/`) && request.method === 'GET') {
			if (!(await carriesTheHostServiceToken(request))) return new Response('host services only', { status: 401 });
			return servedResponse(browserHandoffs.statusOf(decodeURIComponent(pathname.slice(handoffsPath.length + 1))));
		}
		if (request.method !== 'POST') return new Response('post an arrival', { status: 405 });
		if (pathname === mailChangedPath) return tellMailChanged(request);
		const catalogTicket = ticketOf(pathname);
		if (catalogTicket) return recordCatalogs.serve(request, catalogTicket);
		if (!(await carriesTheHostServiceToken(request))) {
			return new Response('this door answers only the host services that hold their shared token', { status: 401 });
		}
		if (pathname === desktopWorkPath) return forwardDesktopWork(request);
		const offered = await request.json().catch(() => null);
		const sent = await serveFileSending(fileTransfer, pathname, offered);
		if (sent) return sent;
		const handed = await serveToolFile(fileTransfer, pathname, offered);
		if (handed) return handed;
		if (pathname === '/inbound') return keepInboundMessage(offered);
		if (pathname === handoffsPath) return servedResponse(await browserHandoffs.register(offered));
		if (pathname === waitingHandoffsPath) return servedResponse(browserHandoffs.waitingFor(offered));
		if (pathname === handoffEndingPath) return servedResponse(await browserHandoffs.endAsAsked(offered));
		if (pathname === seatedOwnersPath) return muteTheSeatedOwnerNamed(offered);
		if (pathname === requestedReadPath) return servedResponse(await serveRequestedRead(requestedReads, offered));
		if (pathname === typingPath) return tellTyping(offered);
		if (pathname === changesPath) return tellChange(offered);
		if (pathname === withdrawalsPath) return tellWithdrawal(offered);
		if (pathname === attachmentsPath) return recordNaming(offered);
		const arrived = readArrivedMessage(offered);
		if (!arrived) return new Response('that is not a message', { status: 400 });
		return Response.json({ told: await tellArrival(arrived) });
	}
});
console.log(`arrivals accepted on 127.0.0.1:${arrivalsPort}`);

void keepWatchingArrivals(arrivalWatchers, (milliseconds, renew) => setTimeout(() => void renew(), milliseconds));

// Whatever the last relay took and had not delivered is still on disk.
inboundTurns.startDraining();

if (await untilChatdTakesMessages(chatdBaseURL, (line) => console.log(line))) {
	console.log(`chatd takes messages at ${chatdBaseURL}, so this computer answers for its company`);
} else {
	console.error(`chatd at ${chatdBaseURL} still takes no messages, so this computer answers for its company without the messenger; a message to the agent waits until chatd takes messages, and on a box with no record of what chatd handed over, one sent more than two minutes before then is never handed to the agent`);
}
gateway = openGatewayConnection();

function servedResponse(served: { status: number; body: unknown }): Response {
	return Response.json(served.body, { status: served.status });
}

async function askTheRecord<Value>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Value> {
	const response = await fetch(`${appURL}${path}`, {
		method,
		signal,
		headers: {
			Authorization: `Bearer ${await hostCredential()}`,
			...(body === undefined ? {} : { 'Content-Type': 'application/json' })
		},
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	if (!response.ok) throw new Error(`the central plane answered ${response.status} for ${path}`);
	return (await response.json()) as Value;
}

async function askTheProject<Value>(functionName: string, body: unknown): Promise<Value> {
	const response = await fetch(`${projectURL.replace(/\/+$/, '')}/functions/v1/${functionName}`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${await hostCredential()}`, 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	if (!response.ok) throw new Error(`the project answered ${response.status} for ${functionName}`);
	return (await response.json()) as Value;
}

async function askForMemberSession(
	requesterEmail: string
): Promise<{ accessToken: string; expiresAt: number }> {
	const response = await fetch(`${appURL}/api/agent/session`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${await hostCredential()}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ kind: 'email', externalID: requesterEmail })
	});
	if (!response.ok) {
		throw new Error(`the central plane would not sign in ${requesterEmail} (${response.status})`);
	}
	return (await response.json()) as { accessToken: string; expiresAt: number };
}

async function askForHostSession(credential: string): Promise<HostSession> {
	const response = await fetch(`${appURL}/api/agent/host-session`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${credential}` }
	});
	if (!response.ok) throw new Error(`the central plane refused this company computer credential (${response.status})`);
	return (await response.json()) as HostSession;
}

async function keepSessionFresh(): Promise<void> {
	if (await hostSession.keepFresh()) console.log('session renewed');
}

async function keepServingWithAFreshSession(): Promise<void> {
	await keepSessionFresh().catch((refusal) => console.error('session renewal failed:', refusal instanceof Error ? refusal.message : refusal));
	await letGoUnlessThisComputerStillHolds();
}

async function letGoUnlessThisComputerStillHolds(): Promise<void> {
	await letGoUnlessStillHolding(() => client.rpc('my_box_holds_the_company'), letGoOfTheGateway);
}

function letGoOfTheGateway(reason: string): void {
	console.error(`${reason}, so the relay lets go of the gateway and stops`);
	gateway?.close();
	process.exit(1);
}

async function keepGoing(what: string, work: () => Promise<void>): Promise<void> {
	try {
		await work();
	} catch (error) {
		console.error(`${what} failed, still listening:`, error instanceof Error ? error.message : error);
	}
}

async function tellAdmindTheDirectoryChanged(): Promise<{ status: number; body: unknown }> {
	const response = await fetch(`${admindBaseURL}/admin/api/directory/changed`, await asAHostService({ method: 'POST' }));
	// The machine records a credential for whoever was just invited before it
	// answers, so the projection on the member rows is healed right behind it.
	isProjectionHealed = false;
	credentials.forgetEveryone();
	memberEmails.forgetAll();
	mailAccounts.forgetAll();

	void keepGoing('healing the messenger projection after the directory changed', async () => {
		await messengerCredentialKind();
	});
	return { status: response.status, body: await answerBodyOf(response) };
}
