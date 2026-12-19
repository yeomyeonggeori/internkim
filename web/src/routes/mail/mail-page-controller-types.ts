import type { MailErrorMessages } from './mail-api';
import type { MailboxCountChanges } from './mail-page-mailbox-count-actions';
import type { ReadInView } from '$lib/read-in-view';
import type { ComposeDraft, MailAccount, MailAccountDraft, Mailbox, MailMessage } from './mail-types';
import type { mailText } from './text';
import type { PageText } from '$lib/i18n/page-text.svelte';

export type MailPageText = PageText<typeof mailText>;

export type MailComposeFocusField = 'to' | 'subject' | 'body';

export type RequestedMailMessage = { mailbox: string; uid: number };

export type MailMessageListFilter = {
	searchText: string;
	isUnreadOnly: boolean;
};

export type MailMessageListFetchResult = {
	messages: MailMessage[];
	nextCursor: string;
};

export type MailMessagePageCacheEntry = MailMessageListFilter & {
	actorEmail: string;
	mailbox: string;
	pageIndex: number;
	cursor: string;
	messages: MailMessage[];
	nextCursor: string;
	fetchedAt: number;
};

export type MailPageControllerState = {
	account: MailAccount;
	accountDraft: MailAccountDraft;
	composeDraft: ComposeDraft;
	mailboxes: Mailbox[];
	messages: MailMessage[];
	messageListCache: Map<string, MailMessagePageCacheEntry>;
	messageDetailCache: Map<string, MailMessage>;
	selectedMailbox: string;
	selectedMessage: MailMessage | null;
	requestedMessage?: RequestedMailMessage | null;
	searchText: string;
	activeSearchText: string;
	messagePageIndex: number;
	nextCursor: string;
	hasMoreMessages: boolean;
	isLoadingNextPage: boolean;
	hasNextPageFailed: boolean;
	isUnreadOnly: boolean;
	isShowingUnreadOnly: boolean;
	canSelectFirstMessage: boolean;
	hasLoadedAccount: boolean;
	isLoading: boolean;
	isSyncing: boolean;
	isLoadingMailboxes: boolean;
	isLoadingMessages: boolean;
	isLoadingMessage: boolean;
	isSavingAccount: boolean;
	isTestingAccount: boolean;
	isSending: boolean;
	isSettingsOpen: boolean;
	isComposeOpen: boolean;
	composeFocusField: MailComposeFocusField;
	errorMessage: string;
	settingsMessage: string;
	composeMessage: string;
	messageListRequestID: number;
	messageDetailRequestID: number;
	readInView: ReadInView<MailMessage>;
	mailboxCountChanges: MailboxCountChanges;
	pageMailboxes: () => Mailbox[];
	visibleMessages: () => MailMessage[];
	mailActorEmail: () => string;
	mailErrors: (fallback: string) => MailErrorMessages;
	resetMessageList: () => void;
	loadMail: () => Promise<void>;
	loadMessages: () => Promise<void>;
	loadMoreMessages: () => Promise<void>;
	setUnreadOnly: (isUnreadOnly: boolean) => Promise<void>;
	onCacheUpdated?: () => void;
};
