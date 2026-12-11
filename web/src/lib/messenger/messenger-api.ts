import {
	copiedForReading,
	stagedInTheStore,
	takenThroughTheHost,
	TransferFailed,
	type ReadableCopy,
	type TransferProgress
} from '$lib/transfer/company-transfer';
import { callCompanyApp } from '$lib/host-bridge';
import { deviceTimeZone } from '$lib/time';
import { failureCauseOf, type FailureCause } from './failure-cause';
import { z } from 'zod';
import { messengerMentionsSchema, personalMessageSchema } from './personal-message-schema';
import type { LinkPreview, LinkVideo } from '../../../../host/relay/link-preview';

export type MessengerPerson = {
	memberID?: string;
	externalID?: string;
};

export type MessengerChannel = {
	id: string;
	platform: string;
	name: string;
	isDirect: boolean;
	isHidden?: boolean;
	isPrivate: boolean;
	position: number;
	participants: MessengerPerson[];
	isWithTheAgent?: boolean;
	webURL?: string;
	description?: string;
	roleOfExternalID?: Record<string, string>;
	unread?: MessengerReadCount;
	lastMessageAt?: string;
	hasNoMessages?: boolean;
};

export type MessengerReadCount = { status: 'exact' | 'at_least'; value: number } | { status: 'unknown' };

export type MessengerReaction = {
	emoji: string;
	imageURL?: string;
	people: MessengerPerson[];
};

export type MessengerAttachment = {
	url: string;
	filename: string;
	contentType: string;
	sizeBytes: number;
	digest: string;
	widthPixels?: number;
	heightPixels?: number;
};

export type KeptAttachment = {
	address: string;
	sizeBytes: number;
	digest: string;
	filename: string;
	contentType: string;
};

export type MessengerMentions = z.infer<typeof messengerMentionsSchema>;

const messengerAskSchema = z.object({
	interactionID: z.string().min(1),
	kind: z.enum(['choice', 'approval']),
	targetExternalID: z.string(),
	options: z.array(z.object({ key: z.string().min(1), label: z.string(), isRecommended: z.boolean() })).min(1),
	resolution: z.object({ key: z.string().optional() }).optional()
});

export type MessengerAsk = z.infer<typeof messengerAskSchema>;

export type MessengerPost = {
	id: string;
	channelID: string;
	parentID?: string;
	author: MessengerPerson;
	body: string;
	postedAt: string;
	editedAt?: string;
	mentions?: MessengerMentions;
	reactions: MessengerReaction[];
	attachments: MessengerAttachment[];
	ask?: MessengerAsk;
	isError?: boolean;
	isRawError?: boolean;
	failureCause?: FailureCause;
};

export type MessengerSearchMatch = Pick<
	MessengerPost,
	'id' | 'channelID' | 'parentID' | 'author' | 'body' | 'postedAt' | 'attachments'
>;

export type { LinkPreview, LinkVideo };

type PersonalConversation = {
	id: string;
	name: string;
	description?: string;
	kind: 'dm' | 'group';
	isHidden?: boolean;
	isPrivate?: boolean;
	avatarURL?: string;
	participantExternalIDs?: string[];
	isWithTheAgent?: boolean;
	webURL?: string;
	roleOfExternalID?: Record<string, string>;
	unread?: MessengerReadCount;
	lastMessageAt?: string;
	hasNoMessages?: boolean;
};
export type PersonalMessage = z.infer<typeof personalMessageSchema>;

type PersonalMessageMatch = Pick<
	PersonalMessage,
	'id' | 'conversationID' | 'parentID' | 'authorExternalID' | 'body' | 'postedAt' | 'attachments'
>;

export class MessengerRefusal extends Error {
	constructor(
		message: string,
		readonly reason: string | undefined,
		readonly remaining?: number
	) {
		super(message);
		this.name = 'MessengerRefusal';
	}
}

async function ask<Value>(capability: string, body?: Record<string, unknown>): Promise<Value> {
	const answer = await callCompanyApp({ capability, body });
	if (answer.status >= 400) {
		throw new MessengerRefusal(
			messageOf(answer.body, `the app answered ${answer.status}`),
			reasonOf(answer.body),
			remainingOf(answer.body)
		);
	}
	return answer.body as Value;
}

function reasonOf(body: unknown): string | undefined {
	if (typeof body !== 'object' || body === null) return undefined;
	const { reason } = body as { reason?: unknown };
	return typeof reason === 'string' ? reason : undefined;
}

function remainingOf(body: unknown): number | undefined {
	if (typeof body !== 'object' || body === null) return undefined;
	const { remaining } = body as { remaining?: unknown };
	return typeof remaining === 'number' ? remaining : undefined;
}

function messageOf(body: unknown, fallback: string): string {
	if (typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string') {
		return (body as { error: string }).error;
	}
	return fallback;
}

export function asChannel(conversation: PersonalConversation, position: number): MessengerChannel {
	return {
		id: conversation.id,
		platform: 'mattermost',
		name: conversation.name,
		isDirect: conversation.kind === 'dm',
		isHidden: conversation.isHidden,
		isPrivate: conversation.isPrivate ?? false,
		position,
		isWithTheAgent: conversation.isWithTheAgent,
		participants: (conversation.participantExternalIDs ?? []).map((externalID) => ({ externalID })),
		webURL: conversation.webURL,
		description: conversation.description,
		roleOfExternalID: conversation.roleOfExternalID,
		unread: conversation.unread,
		lastMessageAt: conversation.lastMessageAt,
		hasNoMessages: conversation.hasNoMessages
	};
}

function askOf(message: PersonalMessage): MessengerAsk | undefined {
	if (message.ask === undefined) return undefined;
	const parsed = messengerAskSchema.safeParse(message.ask);
	if (parsed.success) return parsed.data;
	console.warn('a message asked a question in a shape this app cannot draw', { messageID: message.id, issues: parsed.error.issues });
	return undefined;
}

export function asPost(message: PersonalMessage): MessengerPost {
	return {
		id: message.id,
		channelID: message.conversationID,
		parentID: message.parentID,
		author: { externalID: message.authorExternalID },
		body: message.body,
		postedAt: message.postedAt,
		editedAt: message.editedAt,
		mentions: message.mentions,
		reactions: message.reactions.map((reaction) => ({
			emoji: reaction.emoji,
			imageURL: reaction.imageURL,
			people: reaction.byExternalIDs.map((externalID) => ({ externalID }))
		})),
		attachments: attachmentsOf(message),
		ask: askOf(message),
		isError: message.isFailure === true,
		isRawError: message.isRawFailure === true,
		failureCause: failureCauseOf(message.failureCause)
	};
}

export async function fetchChannels(conversationIDs?: readonly string[]): Promise<MessengerChannel[]> {
	const answer = await ask<{ conversations: PersonalConversation[] }>(
		'person.conversations.list',
		conversationIDs ? { conversationIDs } : undefined
	);
	return answer.conversations.map(asChannel);
}

export async function markReadThrough(channelID: string, messageID: string, threadRootID?: string): Promise<void> {
	await ask('person.read_state.mark', { conversationID: channelID, messageID, parentID: threadRootID });
}

export async function markEveryConversationRead(): Promise<void> {
	await ask('person.read_state.mark_all');
}

export async function announceTyping(channelID: string, threadRootID?: string): Promise<void> {
	await ask('person.typing.send', { conversationID: channelID, ...(threadRootID ? { parentID: threadRootID } : {}) });
}

export type MessengerDirectoryPerson = { externalID: string; name: string; avatarURL?: string };

export type MessengerPeopleList = { people: MessengerDirectoryPerson[]; agentExternalID: string };

export async function fetchPeople(): Promise<MessengerPeopleList> {
	const answer = await ask<{ people: MessengerDirectoryPerson[]; agentExternalID?: string }>('person.people.list');
	return { people: answer.people, agentExternalID: answer.agentExternalID ?? '' };
}

export async function openDirectChannel(externalIDs: string[]): Promise<MessengerChannel> {
	const conversation = await ask<PersonalConversation>('person.dm.ensure', {
		counterpartExternalIDs: externalIDs
	});
	return asChannel(conversation, 0);
}

export async function hideDirectChannel(channelID: string): Promise<void> {
	await ask('person.dm.hide', { conversationID: channelID });
}

export async function revealDirectChannel(channelID: string): Promise<void> {
	await ask('person.dm.reveal', { conversationID: channelID });
}

export type NewChannel = {
	name: string;
	description?: string;
	visibility: 'open' | 'private';
	memberExternalIDs: string[];
};

export type CreatedChannel = { channel: MessengerChannel; uninvitedExternalIDs: string[] };

export async function createChannel(channel: NewChannel): Promise<CreatedChannel> {
	const created = await ask<PersonalConversation & { uninvitedExternalIDs?: string[] }>(
		'person.channel.create',
		channel
	);
	return { channel: asChannel(created, 0), uninvitedExternalIDs: created.uninvitedExternalIDs ?? [] };
}

export type OpenChannel = { id: string; name: string; description?: string };

export async function fetchOpenChannels(): Promise<OpenChannel[]> {
	const answer = await ask<{ channels: PersonalConversation[] }>('person.channels.open.list');
	return answer.channels.map(({ id, name, description }) => ({ id, name, description }));
}

export async function joinChannel(channelID: string): Promise<void> {
	await ask('person.channel.join', { conversationID: channelID });
}

export async function addChannelMembers(channelID: string, memberExternalIDs: string[]): Promise<string[]> {
	const answer = await ask<{ uninvitedExternalIDs?: string[] }>('person.channel.members.add', {
		conversationID: channelID,
		memberExternalIDs
	});
	return answer.uninvitedExternalIDs ?? [];
}

export async function leaveChannel(channelID: string): Promise<void> {
	await ask('person.channel.leave', { conversationID: channelID });
}

export async function handOverChannel(channelID: string, newOwnerExternalID: string): Promise<void> {
	await ask('person.channel.owner.set', { conversationID: channelID, externalID: newOwnerExternalID });
}

export async function addChannelOwner(channelID: string, externalID: string): Promise<void> {
	await ask('person.channel.owner.add', { conversationID: channelID, externalID });
}

export async function removeChannelMember(channelID: string, externalID: string): Promise<void> {
	await ask('person.channel.member.remove', { conversationID: channelID, externalID });
}

export type ChannelChange = {
	name?: string;
	visibility?: NewChannel['visibility'];
};

export async function changeChannel(channelID: string, change: ChannelChange): Promise<{ name?: string }> {
	return await ask<{ name?: string }>('person.channel.change', { conversationID: channelID, ...change });
}

export async function archiveChannel(channelID: string): Promise<void> {
	await ask('person.channel.archive', { conversationID: channelID });
}

export type ArchivedChannel = {
	id: string;
	name: string;
	isPrivate: boolean;
	archivedByName: string;
	archivedAt: string;
};

export async function fetchArchivedChannels(): Promise<ArchivedChannel[]> {
	const answer = await ask<{ channels: ArchivedChannel[] }>('person.channels.archived.list');
	return answer.channels;
}

export async function restoreArchivedChannel(channelID: string): Promise<void> {
	await ask('person.channel.restore', { conversationID: channelID });
}

export async function deleteArchivedChannel(channelID: string): Promise<void> {
	await ask('person.channel.archived.delete', { conversationID: channelID });
}

export type MessengerPostPage = { posts: MessengerPost[]; hasMoreBefore: boolean; readAt?: string };

export type MessengerPostChanges = { posts: MessengerPost[]; withdrawnIDs: string[]; readAt: string };

type MessagesAnswer = {
	messages: PersonalMessage[];
	hasMoreBefore?: boolean;
	withdrawnIDs?: string[];
	hasMoreSince?: boolean;
	readAt?: string;
};

function askForMessages(body: Record<string, unknown>): Promise<MessagesAnswer> {
	return ask<MessagesAnswer>('person.messages.list', body);
}

export async function fetchPosts(channelID: string, before?: string): Promise<MessengerPostPage> {
	const answer = await askForMessages({ conversationID: channelID, before });
	return { posts: answer.messages.map(asPost), hasMoreBefore: answer.hasMoreBefore === true, readAt: answer.readAt };
}

export async function fetchPostChanges(channelID: string, since: string): Promise<MessengerPostChanges | undefined> {
	const answer = await askForMessages({ conversationID: channelID, since });
	if (answer.hasMoreSince !== false || !answer.withdrawnIDs || !answer.readAt) return undefined;
	return { posts: answer.messages.map(asPost), withdrawnIDs: answer.withdrawnIDs, readAt: answer.readAt };
}

export type MessengerInboxReason = 'mention' | 'direct' | 'thread_reply' | 'channel';

export type MessengerInboxItem = {
	reason: MessengerInboxReason;
	isUnread: boolean;
	message: MessengerSearchMatch;
};

export type MessengerInbox = { items: MessengerInboxItem[]; hasMoreBefore: boolean };

export async function fetchInbox(
	until?: string,
	excludeConversationIDs?: ReadonlySet<string> | readonly string[]
): Promise<MessengerInbox> {
	const excluded = excludeConversationIDs ? [...new Set(excludeConversationIDs)].sort() : [];
	const body: Record<string, unknown> = {};
	if (until) body.until = until;
	if (excluded.length > 0) body.excludeConversationIDs = excluded;
	const answer = await ask<{
		items: { reason: MessengerInboxReason; isUnread: boolean; message: PersonalMessageMatch }[];
		hasMoreBefore?: boolean;
	}>('person.inbox.list', Object.keys(body).length > 0 ? body : undefined);
	const items = answer.items.map((item) => ({
		reason: item.reason,
		isUnread: item.isUnread,
		message: asSearchMatch(item.message)
	}));
	return { items, hasMoreBefore: answer.hasMoreBefore ?? false };
}

function asSearchMatch(match: PersonalMessageMatch): MessengerSearchMatch {
	return {
		id: match.id,
		channelID: match.conversationID,
		parentID: match.parentID,
		author: { externalID: match.authorExternalID },
		body: match.body,
		postedAt: match.postedAt,
		attachments: attachmentsOf(match)
	};
}

function attachmentsOf(message: Pick<PersonalMessage, 'attachments'>): MessengerAttachment[] {
	return (message.attachments ?? []).map((attachment) => ({
		url: attachment.id,
		filename: attachment.filename,
		contentType: attachment.contentType,
		sizeBytes: attachment.sizeBytes,
		digest: attachment.digest ?? '',
		widthPixels: attachment.widthPixels,
		heightPixels: attachment.heightPixels
	}));
}

export async function searchPosts(channelID: string, query: string): Promise<MessengerSearchMatch[]> {
	const answer = await ask<{ matches: PersonalMessageMatch[] }>('person.messages.search', {
		conversationID: channelID,
		query
	});
	return answer.matches.map(asSearchMatch);
}

export function copyAttachmentForReading(
	attachment: MessengerAttachment,
	onProgress?: TransferProgress
): Promise<ReadableCopy> {
	return copiedForReading(
		'person.media.prepare',
		{ mediaURL: attachment.url, filename: attachment.filename, contentType: attachment.contentType, digest: attachment.digest },
		onProgress
	);
}

export type OutgoingAttachment = {
	filename: string;
	contentType: string;
	content: Blob;
};

export function keptAttachmentOf(result: unknown): KeptAttachment {
	const kept = (result as { attachment?: Partial<KeptAttachment> } | null)?.attachment;
	if (!kept || typeof kept.address !== 'string' || typeof kept.digest !== 'string') {
		throw new TransferFailed(502, 'the company computer took the file and said nothing about where it went');
	}
	return {
		address: kept.address,
		digest: kept.digest,
		sizeBytes: typeof kept.sizeBytes === 'number' ? kept.sizeBytes : 0,
		filename: typeof kept.filename === 'string' ? kept.filename : '',
		contentType: typeof kept.contentType === 'string' ? kept.contentType : 'application/octet-stream'
	};
}

export type StagedAttachment = {
	object: string;
	filename: string;
	contentType: string;
	sizeBytes: number;
	kept?: KeptAttachment;
};

export async function stageAttachmentForSending(
	attachment: OutgoingAttachment,
	onProgress?: TransferProgress
): Promise<StagedAttachment> {
	const object = await stagedInTheStore(attachment.content, attachment.contentType, onProgress);
	return { object, filename: attachment.filename, contentType: attachment.contentType, sizeBytes: attachment.content.size };
}

export async function keepStagedAttachment({ object, filename, contentType }: StagedAttachment): Promise<KeptAttachment> {
	return keptAttachmentOf(await takenThroughTheHost('person.media.upload', { object, filename, contentType }));
}

export async function keepAttachmentForSending(
	attachment: OutgoingAttachment,
	onProgress?: TransferProgress
): Promise<KeptAttachment> {
	return keepStagedAttachment(await stageAttachmentForSending(attachment, onProgress));
}

export type MessengerAnswer = { interactionID: string; key: string };

export type MessengerSend = { sendID: string; sentAt: string };

export async function writePost(
	channelID: string,
	body: string,
	parentID?: string,
	attachments: KeptAttachment[] = [],
	mentions?: MessengerMentions,
	answer?: MessengerAnswer,
	send?: MessengerSend
): Promise<MessengerPost> {
	const message = await ask<PersonalMessage>('person.message.send', {
		conversationID: channelID,
		body,
		parentID,
		attachments,
		mentions,
		answer,
		...send,
		timeZone: deviceTimeZone() || undefined
	});
	return asPost(message);
}

export async function editPost(
	channelID: string,
	messageID: string,
	body: string,
	mentions?: MessengerMentions
): Promise<void> {
	await ask('person.message.edit', { conversationID: channelID, messageID, body, mentions });
}

export async function deletePost(channelID: string, messageID: string): Promise<void> {
	await ask('person.message.delete', { conversationID: channelID, messageID });
}

export async function addReaction(channelID: string, messageID: string, emoji: string): Promise<void> {
	await ask('person.reaction.add', { conversationID: channelID, messageID, emoji });
}

export async function removeReaction(channelID: string, messageID: string, emoji: string): Promise<void> {
	await ask('person.reaction.remove', { conversationID: channelID, messageID, emoji });
}

export async function fetchCustomEmojiNames(): Promise<string[]> {
	const answer = await ask<{ emoji: { name: string }[] }>('person.emoji.list');
	return answer.emoji.map((emoji) => emoji.name);
}

export async function fetchCustomEmojiImage(name: string): Promise<{ dataURL: string } | null> {
	const answer = await ask<{ image: { dataURL: string } | null }>('person.emoji.image', { name });
	return answer.image;
}

export type KeptPicture = { address: string };

// A face is answered the way a file is: as an object in the company's bucket
// the reader signs for. The avatar URL names the bytes, so one the company has
// kept before is answered without the messenger being read at all.
export async function keepPersonPictureForReading(person: {
	externalID: string;
	avatarURL: string;
}): Promise<KeptPicture | null> {
	const answer = await ask<{ picture: KeptPicture | null }>('person.picture', person);
	return answer.picture;
}

export type KnownPicture = { externalID: string; avatarURL: string };

export function setOwnMessengerPicture(mediaURL: string): Promise<KnownPicture> {
	return ask<KnownPicture>('person.profile.picture.set', { mediaURL });
}

export function fetchLinkPreview(url: string): Promise<LinkPreview | null> {
	return ask<LinkPreview | null>('asset.link', { url });
}
