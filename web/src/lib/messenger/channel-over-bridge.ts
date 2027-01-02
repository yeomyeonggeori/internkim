import { channelName } from './channel-name';
import { currentPersonNameLocale } from '$lib/person-name.svelte';
import { supabaseMember } from '$lib/supabase-session';
import { customEmoji } from '$lib/stores/custom-emoji.svelte';
import { attachmentSource } from '$lib/stores/attachment-source.svelte';
import { emojifyText, glyphOfEmojiName } from './emoji-glyph';
import type { FailureCause } from './failure-cause';
import { attachmentKindOf, type AttachmentKind } from './attachment-kind';
import { messageTextBeside } from '$lib/components/channel/message-text-beside';
import { customEmojiNamesIn } from './custom-emoji-names';
import { messengerCacheScope, requireCurrentMessengerScope } from './cache-scope';
import { postOfArrival } from './arrived-post';
import {
	addReaction,
	deletePost,
	editPost,
	fetchChannels,
	fetchInbox,
	fetchPostChanges,
	fetchPosts,
	fetchThreadPosts,
	fetchThreadRootPosts,
	openDirectChannel,
	removeReaction,
	searchPosts,
	writePost,
	type MessengerAnswer,
	type MessengerAsk,
	type InboxPageRequest,
	type KeptAttachment,
	type MessengerSend,
	type MessengerChannel,
	type MessengerInboxReason,
	type MessengerPerson,
	type MessengerPost,
	type MessengerPostPage,
	type MessengerSearchMatch
} from './messenger-api';
import {
	externalIDsOfMember,
	personKey,
	type MessengerDirectory
} from './messenger-directory';
import type { ChannelInteraction } from '$lib/components/channel/channel-api';
import { agentName, fetchMessengerPeople, isTheAgent, messengerPersonLabel, messengerPersonNames, type MessengerPeople } from './messenger-people';

type ChannelSummary = {
	id: string;
	name: string;
	kind: 'dm' | 'group';
	isHidden: boolean;
	isPrivate: boolean;
	counterpart?: MessengerPerson & { isAgent: boolean };
	members?: ChannelMember[];
	myRole?: ChannelRole;
	isWithTheAgent: boolean;
	description?: string;
	platform?: string;
	webURL?: string;
};
type Person = { id: string; name: string };
type ChannelRole = 'owner' | 'admin' | 'member';
type ChannelMember = MessengerPerson & { name: string; writtenNames: string[]; role: ChannelRole };
type Participant = { id: string; name: string; memberID?: string; externalID?: string; isWebhook?: true };
type Reaction = { emoji: string; value: string; count: number; reactedByMe: boolean; imageURL?: string; people: Participant[] };
// url is where the message says the file is, which names it and is what the
// body's own link is stripped against; source is where this browser can
// actually open it.
type Attachment = {
	kind: AttachmentKind;
	url: string;
	source?: string;
	filename?: string;
	mimeType?: string;
	sizeBytes?: number;
	widthPixels?: number;
	heightPixels?: number;
};
type Message = {
	id: string;
	threadRootId?: string;
	sender: Participant;
	text: string;
	sentAt: string;
	editedAt?: string;
	mentions?: Mentions;
	reactions?: Reaction[];
	attachments?: Attachment[];
	interaction?: ChannelInteraction;
	answeredMessageIDs?: string[];
	isCheckpoint?: boolean;
	isError?: boolean;
	isRawError?: boolean;
	isWordsOnlyAnswer?: boolean;
	failureCause?: FailureCause;
	isTemporary?: boolean;
	lastReplyAt?: string;
};
type Mentions = { externalIDs: string[]; isEveryone: boolean };
type Conversation = {
	conversationID: string;
	currentUserID: string;
	messages: Message[];
	hasMoreBefore: boolean;
	historyCursor: string;
	agent?: Participant;
	readAt?: string;
};

type ConversationChanges = {
	currentUserID: string;
	messages: Message[];
	withdrawnIDs: string[];
	agent?: Participant;
	readAt: string;
};

// key is the one name this app knows the reader by; names is every name they
// answer to, because a conversation carries whichever one the messenger it came
// from uses.
type Viewer = { key: string; names: Set<string> };

function externalIDOf(person: MessengerPerson, people: MessengerDirectory): string {
	if (person.externalID) return person.externalID;
	return person.memberID ? (externalIDsOfMember(people, person.memberID)[0] ?? '') : '';
}

async function whoIsReading(people: MessengerDirectory): Promise<Viewer> {
	const { memberID } = await supabaseMember();
	if (!memberID) return { key: '', names: new Set() };
	const key = personKey({ memberID });
	const messengerAccounts = externalIDsOfMember(people, memberID).map((externalID) => personKey({ externalID }));
	return { key, names: new Set([key, ...messengerAccounts]) };
}

function isViewer(person: MessengerPerson, people: MessengerDirectory, viewer: Viewer): boolean {
	return viewer.names.has(canonicalKey(person, people)) || viewer.names.has(personKey(person));
}

function canonicalKey(person: MessengerPerson, people: MessengerDirectory): string {
	const memberID = person.memberID ?? (person.externalID ? people.memberOfExternal.get(person.externalID) : undefined);
	return memberID ? personKey({ memberID }) : personKey(person);
}

// The screen tells the reader's own messages apart by comparing this id against
// currentUserID, so one of theirs carries the id this app knows them by whatever
// the messenger called its author.
function senderOf(person: MessengerPerson, people: MessengerPeople, viewer: Viewer): Participant {
	return { ...participantOf(person, people), id: idAsTheReaderKnowsIt(person, people, viewer) };
}

function idAsTheReaderKnowsIt(person: MessengerPerson, people: MessengerDirectory, viewer: Viewer): string {
	return isViewer(person, people, viewer) ? viewer.key : canonicalKey(person, people);
}

function interactionOf(ask: MessengerAsk, people: MessengerPeople, viewer: Viewer): ChannelInteraction {
	const { targetExternalID, ...question } = ask;
	if (!targetExternalID) return { ...question, targetID: '', targetName: '' };
	const target = { externalID: targetExternalID };
	return { ...question, targetID: idAsTheReaderKnowsIt(target, people, viewer), targetName: messengerPersonLabel(target, people) };
}

function participantOf(person: MessengerPerson, people: MessengerPeople): Participant {
	return {
		id: canonicalKey(person, people),
		name: messengerPersonLabel(person, people),
		...(person.webhookName ? { isWebhook: true as const } : {}),
		...placementOf(person, people)
	};
}

function placementOf(person: MessengerPerson, people: MessengerDirectory): MessengerPerson {
	const memberID = person.memberID ?? (person.externalID ? people.memberOfExternal.get(person.externalID) : undefined);
	const externalID = externalIDOf(person, people);
	return { ...(memberID ? { memberID } : {}), ...(externalID ? { externalID } : {}) };
}

export async function bridgeConversations(conversationIDs?: readonly string[]): Promise<ChannelSummary[]> {
	const scope = await messengerCacheScope();
	const [channels, people] = await Promise.all([fetchChannels(conversationIDs), fetchMessengerPeople()]);
	const viewer = await whoIsReading(people);
	await requireCurrentMessengerScope(scope);
	return [...channels]
		.sort((left, right) => left.position - right.position)
		.map((channel) => ({
			id: channel.id,
			name: channelName(
				channel,
				people,
				(person) => isViewer(person, people, viewer),
				currentPersonNameLocale(),
				agentName()
			),
			kind: channel.isDirect ? ('dm' as const) : ('group' as const),
			isHidden: channel.isHidden === true,
			isPrivate: channel.isPrivate,
			counterpart: channel.isDirect ? counterpartOf(channel, people, viewer) : undefined,
			members: channel.isDirect
				? undefined
				: membersOf(channel, people),
			myRole: channel.isDirect ? undefined : roleOfViewer(channel, people, viewer),
			isWithTheAgent: channel.isWithTheAgent === true,
			description: channel.description,
			platform: channel.platform,
			webURL: channel.webURL,
			unread: channel.unread,
			lastMessageAt: channel.lastMessageAt,
			hasNoMessages: channel.hasNoMessages
		}));
}

function counterpartOf(
	channel: MessengerChannel,
	people: MessengerPeople,
	viewer: Viewer
): (MessengerPerson & { isAgent: boolean }) | undefined {
	const other = channel.participants.find((person) => !isViewer(person, people, viewer));
	if (!other) return undefined;
	const placement = placementOf(other, people);
	return { ...placement, isAgent: isTheAgent(placement, people.accounts) };
}

function roleOfViewer(channel: MessengerChannel, people: MessengerDirectory, viewer: Viewer): ChannelRole {
	const me = channel.participants.find((person) => isViewer(person, people, viewer));
	return me ? roleOf(channel, externalIDOf(me, people)) : 'member';
}

function roleOf(channel: MessengerChannel, externalID: string): ChannelRole {
	const role = channel.roleOfExternalID?.[externalID];
	return role === 'owner' || role === 'admin' ? role : 'member';
}

function membersOf(channel: MessengerChannel, people: MessengerPeople): ChannelMember[] {
	return channel.participants.map((person) => {
		const placement = placementOf(person, people);
		return {
			...placement,
			name: messengerPersonLabel(person, people),
			writtenNames: messengerPersonNames(person, people),
			role: roleOf(channel, placement.externalID ?? ''),
			isAgent: isTheAgent(placement, people.accounts)
		};
	});
}

export async function bridgePeople(): Promise<Person[]> {
	const people = await fetchMessengerPeople();
	return [...people.nameOfMember]
		.map(([memberID, name]) => ({ id: memberID, name }))

		.filter((person) => person.name)
		.sort((left, right) => left.name.localeCompare(right.name));
}

export async function bridgeDirectMessage(personID: string): Promise<string> {
	const people = await fetchMessengerPeople();
	const externalID = externalIDsOfMember(people, personID)[0] ?? personID;
	const channel = await openDirectChannel([externalID]);
	return channel.id;
}

export async function bridgeAgentConversation(): Promise<string> {
	return (await openDirectChannel([])).id;
}

export async function bridgeConversation(channelID?: string, before?: string): Promise<Conversation> {
	if (channelID) return conversationToShow(channelID, () => fetchPosts(channelID, before));
	const viewer = await whoIsReading(await fetchMessengerPeople());
	return { conversationID: '', currentUserID: viewer.key, messages: [], hasMoreBefore: false, historyCursor: '' };
}

export function bridgeThreadRoots(channelID: string): Promise<Conversation> {
	return conversationToShow(channelID, () => fetchThreadRootPosts(channelID));
}

export function bridgeThread(channelID: string, threadRootID: string): Promise<Conversation> {
	return conversationToShow(channelID, () => fetchThreadPosts(channelID, threadRootID));
}

async function conversationToShow(channelID: string, readPage: () => Promise<MessengerPostPage>): Promise<Conversation> {
	const scope = await messengerCacheScope();
	const [people, page] = await Promise.all([fetchMessengerPeople(), readPage()]);
	const viewer = await whoIsReading(people);
	await requireCurrentMessengerScope(scope);
	prepareToShow(page.posts, people);
	return conversationPageOf(channelID, page, people, viewer);
}

export async function bridgeConversationRecord(channelID: string, before?: string): Promise<Conversation> {
	const [people, page] = await Promise.all([fetchMessengerPeople(), fetchPosts(channelID, before)]);
	const viewer = await whoIsReading(people);
	return conversationPageOf(channelID, page, people, viewer);
}

export async function bridgeArrivedMessage(arrival: unknown): Promise<Message | undefined> {
	const post = postOfArrival(arrival);
	if (!post) return undefined;
	const people = await fetchMessengerPeople();
	const viewer = await whoIsReading(people);
	prepareToShow([post], people);
	return messageOf(post, people, viewer);
}

function prepareToShow(posts: MessengerPost[], people: MessengerPeople): void {
	void customEmoji.load().then(() => customEmoji.draw(customEmojiNamesIn(posts))).catch((failure: unknown) =>
		console.warn('custom emoji did not load', failure)
	);
	void attachmentSource.wants([...posts].reverse().flatMap((post) => post.attachments));
}

function conversationPageOf(
	channelID: string,
	{ posts, hasMoreBefore, readAt }: MessengerPostPage,
	people: MessengerPeople,
	viewer: Viewer
): Conversation {
	return {
		conversationID: channelID,
		currentUserID: viewer.key,
		messages: posts.map((post) => messageOf(post, people, viewer)),
		hasMoreBefore,
		historyCursor: posts[0]?.id ?? '',
		agent: agentOf(people),
		readAt
	};
}

export async function bridgeConversationChanges(channelID: string, since: string): Promise<ConversationChanges | undefined> {
	const scope = await messengerCacheScope();
	const [people, changes] = await Promise.all([fetchMessengerPeople(), fetchPostChanges(channelID, since)]);
	if (!changes) return undefined;
	const viewer = await whoIsReading(people);
	await requireCurrentMessengerScope(scope);
	prepareToShow(changes.posts, people);
	return {
		currentUserID: viewer.key,
		messages: changes.posts.map((post) => messageOf(post, people, viewer)),
		withdrawnIDs: changes.withdrawnIDs,
		agent: agentOf(people),
		readAt: changes.readAt
	};
}

function agentOf(people: MessengerPeople): Participant | undefined {
	const externalID = people.accounts.agentExternalID;
	return externalID ? participantOf({ externalID }, people) : undefined;
}

function messageOf(post: MessengerPost, people: MessengerPeople, viewer: Viewer): Message {
	return {
		id: post.id,
		threadRootId: post.parentID,
		sender: senderOf(post.author, people, viewer),
		text: emojifyText(post.body),
		sentAt: post.postedAt,
		editedAt: post.editedAt,
		mentions: post.mentions,
		interaction: post.ask ? interactionOf(post.ask, people, viewer) : undefined,
		answeredMessageIDs: post.answeredMessageIDs,
		isCheckpoint: post.isCheckpoint,
		isError: post.isError,
		isRawError: post.isRawError,
		isWordsOnlyAnswer: post.isWordsOnlyAnswer,
		failureCause: post.failureCause,
		isTemporary: post.isTemporary,
		lastReplyAt: post.lastReplyAt,
		reactions: post.reactions.map((reaction) => ({
			emoji: glyphOfEmojiName(reaction.emoji) ?? reaction.emoji,
			value: reaction.emoji,
			count: reaction.people.length,
			imageURL: reaction.imageURL ?? customEmoji.nameToURL.get(reaction.emoji),
			reactedByMe: reaction.people.some((person) => isViewer(person, people, viewer)),
			people: reaction.people.map((person) => participantOf(person, people))
		})),
		attachments: post.attachments.map((attachment) => ({
			kind: attachmentKindOf(attachment.contentType),
			url: attachment.url,
			filename: attachment.filename,
			mimeType: attachment.contentType,
			sizeBytes: attachment.sizeBytes,
			widthPixels: attachment.widthPixels,
			heightPixels: attachment.heightPixels
		}))
	};
}

export type ConversationSearchMatch = {
	id: string;
	threadRootId?: string;
	sender: Participant;
	isMine: boolean;
	text: string;
	sentAt: string;
};

export async function bridgeSearchConversation(channelID: string, query: string): Promise<ConversationSearchMatch[]> {
	const [people, matches] = await Promise.all([fetchMessengerPeople(), searchPosts(channelID, query)]);
	const viewer = await whoIsReading(people);
	return matches.map((match) => searchMatchOf(match, people, viewer));
}

function searchMatchOf(match: MessengerSearchMatch, people: MessengerPeople, viewer: Viewer): ConversationSearchMatch {
	return {
		id: match.id,
		threadRootId: match.parentID,
		sender: participantOf(match.author, people),
		isMine: isViewer(match.author, people, viewer),
		text: emojifyText(match.body),
		sentAt: match.postedAt
	};
}

export type InboxEntry = {
	id: string;
	conversationID: string;
	threadRootId?: string;
	reason: MessengerInboxReason;
	isUnread: boolean;
	sender: Participant;
	text: string;
	attachmentKinds: AttachmentKind[];
	sentAt: string;
};

export type BridgedInbox = { entries: InboxEntry[]; hasMoreBefore: boolean };

export async function bridgeInbox(page: InboxPageRequest = {}): Promise<BridgedInbox> {
	const [people, inbox] = await Promise.all([fetchMessengerPeople(), fetchInbox(page)]);
	const entries = inbox.items.map(({ reason, isUnread, message }) => ({
		id: message.id,
		conversationID: message.channelID,
		threadRootId: message.parentID,
		reason,
		isUnread,
		sender: participantOf(message.author, people),
		text: emojifyText(messageTextBeside(message.body, message.attachments.map((attachment) => attachment.url))),
		attachmentKinds: message.attachments.map((attachment) => attachmentKindOf(attachment.contentType)),
		sentAt: message.postedAt
	}));
	return { entries, hasMoreBefore: inbox.hasMoreBefore };
}

export async function bridgeSendMessage(
	text: string,
	channelID?: string,
	replyToRootID?: string,
	attachments: KeptAttachment[] = [],
	mentions?: Mentions,
	answer?: MessengerAnswer,
	send?: MessengerSend
): Promise<string> {
	if (!channelID) throw new Error('choose a conversation first');
	return (await writePost(channelID, text, replyToRootID, attachments, mentions, answer, send)).id;
}

export async function bridgeEditMessage(
	channelID: string | undefined,
	messageID: string,
	text: string,
	mentions?: Mentions
): Promise<void> {
	if (!channelID) throw new Error('choose a conversation first');
	await editPost(channelID, messageID, text, mentions);
}

export async function bridgeDeleteMessage(channelID: string | undefined, messageID: string): Promise<void> {
	if (!channelID) throw new Error('choose a conversation first');
	await deletePost(channelID, messageID);
}

export async function bridgeAddReaction(channelID: string | undefined, messageID: string, value: string): Promise<void> {
	if (!channelID) throw new Error('choose a conversation first');
	await addReaction(channelID, messageID, value);
}

export async function bridgeRemoveReaction(channelID: string | undefined, messageID: string, value: string): Promise<void> {
	if (!channelID) throw new Error('choose a conversation first');
	await removeReaction(channelID, messageID, value);
}
