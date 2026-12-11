import { heldMessageStorageKey } from '$lib/messenger/cache-scope';
import type { DraftMentions } from '$lib/messenger/mention-draft';
import type { ChannelKeptAttachment, ChannelParticipant, ChannelStagedAttachment } from './channel-api';
import type { HeldMessage, HeldMessageStorage, StoredHeldMessage } from './held-messages.svelte';

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

export function isMentions(value: unknown): value is DraftMentions {
	if (!isRecord(value) || typeof value.isEveryone !== 'boolean') return false;
	return Array.isArray(value.externalIDs) && value.externalIDs.every((externalID) => typeof externalID === 'string');
}

function isSender(value: unknown): value is ChannelParticipant {
	return isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string';
}

function isKeptAttachment(value: unknown): value is ChannelKeptAttachment {
	return (
		isRecord(value) &&
		typeof value.address === 'string' &&
		typeof value.digest === 'string' &&
		typeof value.filename === 'string' &&
		typeof value.contentType === 'string' &&
		typeof value.sizeBytes === 'number'
	);
}

function isStagedAttachment(value: unknown): value is ChannelStagedAttachment {
	return (
		isRecord(value) &&
		(value.kept === undefined || isKeptAttachment(value.kept)) &&
		typeof value.object === 'string' &&
		typeof value.filename === 'string' &&
		typeof value.contentType === 'string' &&
		typeof value.sizeBytes === 'number'
	);
}

function isStoredHeldMessage(value: unknown): value is StoredHeldMessage {
	if (!isRecord(value)) return false;
	if (value.threadRootID !== undefined && typeof value.threadRootID !== 'string') return false;
	return (
		typeof value.id === 'string' &&
		typeof value.sendID === 'string' &&
		Array.isArray(value.attachments) &&
		value.attachments.every(isStagedAttachment) &&
		typeof value.scopeKey === 'string' &&
		typeof value.channelID === 'string' &&
		typeof value.text === 'string' &&
		typeof value.sentAt === 'string' &&
		typeof value.hasFailed === 'boolean' &&
		isMentions(value.mentions) &&
		isSender(value.sender)
	);
}

function withWhatEarlierReleasesLeftOut(value: unknown): unknown {
	if (!isRecord(value)) return value;
	return { attachments: [], sendID: value.id, ...value };
}

function readHeldMessages(scopeKey: string): StoredHeldMessage[] {
	try {
		if (typeof localStorage === 'undefined') return [];
		const stored: unknown = JSON.parse(localStorage.getItem(heldMessageStorageKey(scopeKey)) ?? '[]');
		return Array.isArray(stored) ? stored.map(withWhatEarlierReleasesLeftOut).filter(isStoredHeldMessage) : [];
	} catch (refusal) {
		console.warn('the messenger could not read the messages it holds on this device', refusal);
		return [];
	}
}

function writeHeldMessages(scopeKey: string, messages: StoredHeldMessage[]): void {
	try {
		if (typeof localStorage === 'undefined') return;
		const storageKey = heldMessageStorageKey(scopeKey);
		if (messages.length === 0) localStorage.removeItem(storageKey);
		else localStorage.setItem(storageKey, JSON.stringify(messages));
	} catch (refusal) {
		console.warn('the messenger could not keep the messages it holds on this device', refusal);
	}
}

function changeHeldMessages(scopeKey: string, change: (messages: StoredHeldMessage[]) => StoredHeldMessage[]): void {
	writeHeldMessages(scopeKey, change(readHeldMessages(scopeKey)));
}

export const heldMessageStorage: HeldMessageStorage = {
	read: readHeldMessages,
	add: (message: HeldMessage) =>
		changeHeldMessages(message.scopeKey, (messages) => [
			...messages.filter((stored) => stored.id !== message.id),
			{ ...message, hasFailed: false }
		]),
	replace: (message: HeldMessage) =>
		changeHeldMessages(message.scopeKey, (messages) =>
			messages.map((stored) => (stored.id === message.id ? { ...message, hasFailed: stored.hasFailed } : stored))
		),
	remove: (scopeKey, messageID) =>
		changeHeldMessages(scopeKey, (messages) => messages.filter((stored) => stored.id !== messageID)),
	markFailed: (scopeKey, messageID) =>
		changeHeldMessages(scopeKey, (messages) =>
			messages.map((stored) => (stored.id === messageID ? { ...stored, hasFailed: true } : stored))
		),
	forgetScope: (scopeKey) => writeHeldMessages(scopeKey, [])
};
