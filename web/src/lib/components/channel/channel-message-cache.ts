import type { ChannelMessage } from './channel-api';
import { forgetStoredMessages, messageStorageKey, messengerCacheKey, onMessengerCacheReset, readerStorageKey } from '$lib/messenger/cache-scope';

const storedMessageLimit = 50;

type KeptRead = { readAt?: string; hasMoreBefore?: boolean };

type KeptMessages = KeptRead & { messages: ChannelMessage[] };

const keptByChannel = new Map<string, KeptMessages>();

function readStoredMessages(storageKey: string): KeptMessages | undefined {
	try {
		if (typeof localStorage === 'undefined') return undefined;
		const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
		if (Array.isArray(stored)) return { messages: stored as ChannelMessage[] };
		if (typeof stored !== 'object' || stored === null || !('messages' in stored) || !Array.isArray(stored.messages)) return undefined;
		const readAt = 'readAt' in stored && typeof stored.readAt === 'string' ? stored.readAt : undefined;
		const hasMoreBefore = 'hasMoreBefore' in stored && typeof stored.hasMoreBefore === 'boolean' ? stored.hasMoreBefore : undefined;
		return { messages: stored.messages as ChannelMessage[], readAt, hasMoreBefore };
	} catch {
		return undefined;
	}
}

function withoutSignedSources(message: ChannelMessage): ChannelMessage {
	if (!message.attachments) return message;
	return { ...message, attachments: message.attachments.map((attachment) => ({ ...attachment, source: undefined })) };
}

function storeMessages(storageKey: string, { messages, readAt, hasMoreBefore }: KeptMessages): void {
	try {
		if (typeof localStorage !== 'undefined') {
			const stored = {
				messages: messages.slice(-storedMessageLimit).map(withoutSignedSources),
				readAt,
				hasMoreBefore: messages.length > storedMessageLimit || hasMoreBefore
			};
			localStorage.setItem(storageKey, JSON.stringify(stored));
		}
	} catch (refusal) {
		console.warn('the channel could not keep its messages on this device', refusal);
	}
}

function keptMessagesOf(channelID: string | undefined): KeptMessages | undefined {
	const scope = messengerCacheKey();
	if (!channelID || !scope) return undefined;
	const key = JSON.stringify([scope, channelID]);
	const held = keptByChannel.get(key);
	if (held) return held;
	const stored = readStoredMessages(messageStorageKey(scope, channelID));
	if (stored) keptByChannel.set(key, stored);
	return stored;
}

export function getCachedMessages(channelID: string | undefined): ChannelMessage[] | undefined {
	return keptMessagesOf(channelID)?.messages;
}

export function getCachedReadAt(channelID: string | undefined): string | undefined {
	return keptMessagesOf(channelID)?.readAt;
}

export function getCachedHistoryStart(channelID: string | undefined): { hasMoreBefore: boolean; historyCursor: string } {
	const kept = keptMessagesOf(channelID);
	const historyCursor = kept?.messages[0]?.id ?? '';
	return { hasMoreBefore: historyCursor !== '' && kept?.hasMoreBefore !== false, historyCursor };
}

export function setCachedMessages(channelID: string | undefined, messages: ChannelMessage[], read: KeptRead = {}): void {
	const scope = messengerCacheKey();
	if (!channelID || !scope) return;
	const previous = keptMessagesOf(channelID);
	const kept = {
		messages,
		readAt: read.readAt ?? previous?.readAt,
		hasMoreBefore: read.hasMoreBefore ?? previous?.hasMoreBefore
	};
	keptByChannel.set(JSON.stringify([scope, channelID]), kept);
	storeMessages(messageStorageKey(scope, channelID), kept);
}

let readerID = '';
let generation = 0;

export function channelMessageCacheGeneration(): number {
	return generation;
}

export function getCachedReaderID(): string {
	if (readerID) return readerID;
	const scope = messengerCacheKey();
	if (!scope) return '';
	try {
		return typeof localStorage === 'undefined' ? '' : localStorage.getItem(readerStorageKey(scope)) ?? '';
	} catch {
		return '';
	}
}

export function setCachedReaderID(id: string): void {
	readerID = id;
	const scope = messengerCacheKey();
	if (!scope) return;
	try {
		if (typeof localStorage !== 'undefined') localStorage.setItem(readerStorageKey(scope), id);
	} catch (refusal) {
		console.warn('the channel could not keep its reader on this device', refusal);
	}
}

export function clearChannelMessageCache(): void {
	generation += 1;
	keptByChannel.clear();
	readerID = '';
	forgetStoredMessages();
}

onMessengerCacheReset(clearChannelMessageCache);
