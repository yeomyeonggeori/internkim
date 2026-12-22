import { isSupabaseConfigured } from '$lib/supabase';
import { isNothingUnread, readConversation } from './conversation-changes';
import { conversationList } from './conversation-list.svelte';
import { createReadMarker } from './conversation-read-marker';
import { markReadThrough } from './messenger-api';

export type InboxReadShower = (conversationID: string, threadRootID: string | undefined, writing: Promise<unknown>) => void;

export type ConversationReading = {
	readThrough: (conversationID: string | undefined, messageID: string, threadRootID?: string) => void;
	showConversationRead: (conversationID: string, writing: Promise<unknown>) => void;
};

export function createConversationReading(showInboxRead: InboxReadShower): ConversationReading {
	const readMarker = createReadMarker(markReadThrough);

	function forgetReadingOfUnread(conversationID: string): void {
		const shown = conversationList.conversations.find((conversation) => conversation.id === conversationID);
		if (shown && !isNothingUnread(shown.unread)) readMarker.forget(conversationID);
	}

	function showConversationRead(conversationID: string, writing: Promise<unknown>): void {
		forgetReadingOfUnread(conversationID);
		conversationList.change(conversationID, readConversation, writing);
	}

	function readThrough(conversationID: string | undefined, messageID: string, threadRootID?: string): void {
		if (!conversationID || !isSupabaseConfigured()) return;
		if (!threadRootID) forgetReadingOfUnread(conversationID);
		const writing = readMarker.mark(conversationID, messageID, threadRootID);
		if (!threadRootID) conversationList.change(conversationID, readConversation, writing);
		showInboxRead(conversationID, threadRootID, writing);
		writing.catch((failure: unknown) => console.warn('the messenger did not record how far this conversation was read', failure));
	}

	return { readThrough, showConversationRead };
}
