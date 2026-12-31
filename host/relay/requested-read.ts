import type { Answered } from './held-asks';
import { readMarkAllCapability, readMarkCapability } from './read-clearing';

export const requestedReadPath = '/conversations/read';

export type RequestedRead = {
	requester: string;
	conversationID: string;
	messageID: string;
	threadMessageID: string;
};

export type RequestedReadDependencies = {
	memberIDOfEmail: (email: string) => Promise<string | null>;
	serveAsMember: (capability: string, body: Record<string, unknown>, memberID: string) => Promise<Answered>;
};

export function requestedReadOf(offered: unknown): RequestedRead | null {
	if (typeof offered !== 'object' || offered === null) return null;
	const held = new Map<string, unknown>(Object.entries(offered));
	const requester = text(held.get('requester'));
	const conversationID = text(held.get('conversationID'));
	if (!requester || !conversationID) return null;
	return { requester, conversationID, messageID: text(held.get('messageID')), threadMessageID: text(held.get('threadMessageID')) };
}

export async function serveRequestedRead(dependencies: RequestedReadDependencies, offered: unknown): Promise<Answered> {
	const read = requestedReadOf(offered);
	if (!read) return { status: 400, body: { error: 'a read names its requester and its conversationID' } };
	const memberID = await dependencies.memberIDOfEmail(read.requester);
	if (!memberID) return { status: 403, body: { error: 'the requester is no active member of this company' } };
	return dependencies.serveAsMember(...screenCallOf(read), memberID);
}

function screenCallOf(read: RequestedRead): [capability: string, body: Record<string, unknown>] {
	const { conversationID, messageID, threadMessageID } = read;
	if (!messageID) return [readMarkAllCapability, { conversationIDs: [conversationID] }];
	return [readMarkCapability, { conversationID, messageID, ...(threadMessageID ? { parentID: threadMessageID } : {}) }];
}

function text(offered: unknown): string {
	return typeof offered === 'string' ? offered.trim() : '';
}
