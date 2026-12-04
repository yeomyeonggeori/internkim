import { createScopedCache } from '$lib/cache/scoped-cache';
import { registerSignOutCleanup } from '$lib/sign-out-cleanup';
import { fetchMailBootstrap } from './mail-api';
import { mailMessagePageSize } from './mail-message-page-cache';
import {
	loadMailBootstrap,
	openMailSettings,
	saveMailAccountDraft,
	testMailAccountDraft
} from './mail-page-account-actions';
import { openMailCompose, openMailForward, openMailReply, sendMailComposeDraft } from './mail-page-compose-actions';
import {
	hasCachedNextMessagePage,
	loadMessagesPage,
	loadPageMailboxes,
	moveSelectedMailMessage,
	prefetchMessageDetail,
	selectMailPageMailbox,
	selectMailPageMessage,
	setMailMessageRead,
	setMailPageUnreadOnly
} from './mail-page-message-actions';
import { createMailAccountDraft, emptyComposeDraft, emptyMailAccount } from './mail-account-draft';
import { resolveMailActorEmail } from './mail-request-actor';
import {
	availableMailMoveTargets,
	defaultMailboxes,
	displayedMailboxes,
	mailApiErrorMessages,
	mailMessageBody,
	mailMessageBodyHTML,
	selectedMailboxLabel,
	visibleMailMessages
} from './mail-page-utils';
import type { MailMoveTarget } from './mail-page-utils';
import type { ComposeDraft, MailAccount, MailAccountDraft, Mailbox, MailMessage } from './mail-types';
import { discardDeniedMail, isMailAccessDenied } from './mail-read-error';
import type { MailComposeFocusField, MailMessagePageCacheEntry, MailPageText, RequestedMailMessage } from './mail-page-controller-types';

type MailScopeCache = {
	account: MailAccount;
	hasLoadedAccount: boolean;
	mailboxes: Mailbox[];
	selectedMailbox: string;
	messages: MailMessage[];
	selectedMessage: MailMessage | null;
	activeSearchText: string;
	messagePageIndex: number;
	nextCursor: string;
	hasMoreMessages: boolean;
	messageListCache: Map<string, MailMessagePageCacheEntry>;
	messageDetailCache: Map<string, MailMessage>;
};

const mailCacheByScope = createScopedCache<MailScopeCache>({ maxEntries: 4, clearOnSignOut: false });
let mailCacheGeneration = 0;
const inFlightMailPreloads = new Map<string, Promise<void>>();

export function clearMailScopeCache(scope?: string): void {
	mailCacheGeneration += 1;
	if (!scope) {
		mailCacheByScope.clear();
		inFlightMailPreloads.clear();
		return;
	}
	mailCacheByScope.delete(scope);
	inFlightMailPreloads.delete(scope);
}

export function preloadMailScope(scope: string): Promise<void> {
	if (!scope || mailCacheByScope.get(scope)) return Promise.resolve();
	const existing = inFlightMailPreloads.get(scope);
	if (existing) return existing;
	const generation = mailCacheGeneration;
	const request = (async () => {
		try {
			const query = new URLSearchParams({ mailbox: 'INBOX', limit: String(mailMessagePageSize) });
			const bootstrap = await fetchMailBootstrap(query, { fallback: '', serviceUnavailable: '' });
			if (generation !== mailCacheGeneration || mailCacheByScope.get(scope)) return;
			const account = { ...emptyMailAccount, ...bootstrap.account };
			const selectedMailbox = account.defaultMailbox || 'INBOX';
			const mailboxes = account.isConfigured && bootstrap.hasCachedMailboxes ? bootstrap.mailboxes : [];
			const messages = account.isConfigured && bootstrap.hasCachedMessages ? bootstrap.messages : [];
			const nextCursor = account.isConfigured && bootstrap.hasCachedMessages ? bootstrap.nextCursor : '';
			mailCacheByScope.set(scope, {
				account,
				hasLoadedAccount: true,
				mailboxes,
				selectedMailbox,
				messages,
				selectedMessage: null,
				activeSearchText: '',
				messagePageIndex: 0,
				nextCursor,
				hasMoreMessages: nextCursor !== '',
				messageListCache: new Map(),
				messageDetailCache: new Map()
			});
		} catch {
			// Best-effort hover preload; mount-time loadMail handles visible errors.
		}
	})();
	inFlightMailPreloads.set(scope, request);
	void request.finally(() => {
		if (inFlightMailPreloads.get(scope) === request) {
			inFlightMailPreloads.delete(scope);
		}
	});
	return request;
}

registerSignOutCleanup(() => clearMailScopeCache());

export function createMailPageController(text: MailPageText, cacheScope = '') {
	return new MailPageController(text, cacheScope);
}

class MailPageController {
	account = $state<MailAccount>(emptyMailAccount);
	accountDraft = $state<MailAccountDraft>({ ...emptyMailAccount, imapPassword: '', smtpPassword: '' });
	composeDraft = $state<ComposeDraft>(emptyComposeDraft);
	mailboxes = $state<Mailbox[]>([]);
	messages = $state<MailMessage[]>([]);
	messageListCache = new Map<string, MailMessagePageCacheEntry>();
	messageDetailCache = new Map<string, MailMessage>();
	selectedMailbox = $state('INBOX');
	selectedMessage = $state<MailMessage | null>(null);
	requestedMessage = $state<RequestedMailMessage | null>(null);
	searchText = $state('');
	activeSearchText = $state('');
	messagePageIndex = $state(0);
	nextCursor = $state('');
	hasMoreMessages = $state(false);
	isUnreadOnly = $state(false);
	canSelectFirstMessage = $state(true);
	hasLoadedAccount = $state(false);
	isLoading = $state(false);
	isSyncing = $state(false);
	isLoadingMailboxes = $state(false);
	isLoadingMessages = $state(false);
	isLoadingMessage = $state(false);
	isSavingAccount = $state(false);
	isTestingAccount = $state(false);
	isSending = $state(false);
	isSettingsOpen = $state(false);
	isComposeOpen = $state(false);
	composeFocusField = $state<MailComposeFocusField>('to');
	errorMessage = $state('');
	settingsMessage = $state('');
	composeMessage = $state('');
	messageListRequestID = 0;
	messageDetailRequestID = 0;

	constructor(
		private readonly text: MailPageText,
		private readonly cacheScope = ''
	) {
		const cached = cacheScope ? mailCacheByScope.get(cacheScope) : undefined;
		if (cached) {
			this.account = cached.account;
			this.accountDraft = createMailAccountDraft(cached.account);
			this.hasLoadedAccount = cached.hasLoadedAccount;
			this.mailboxes = cached.mailboxes;
			this.selectedMailbox = cached.selectedMailbox;
			this.messages = cached.messages;
			this.selectedMessage = cached.selectedMessage;
			this.activeSearchText = cached.activeSearchText;
			this.messagePageIndex = cached.messagePageIndex;
			this.nextCursor = cached.nextCursor;
			this.hasMoreMessages = cached.hasMoreMessages;
			this.messageListCache = cached.messageListCache;
			this.messageDetailCache = cached.messageDetailCache;
		}
	}

	pageMailboxes = () => displayedMailboxes(this.account, this.mailboxes, defaultMailboxes(this.text));
	moveTargets = () => availableMailMoveTargets(this.pageMailboxes());
	visibleMessages = () => visibleMailMessages(this.messages, this.isUnreadOnly);
	canLoadMoreMessages = () => this.hasMoreMessages || hasCachedNextMessagePage(this);
	selectedMessageBody = () => mailMessageBody(this.selectedMessage);
	selectedMessageBodyHTML = () => mailMessageBodyHTML(this.selectedMessage);
	selectedMailboxLabel = () => selectedMailboxLabel(this.pageMailboxes(), this.selectedMailbox);

	private persistCache(): void {
		if (!this.cacheScope || !this.hasLoadedAccount) return;
		mailCacheByScope.set(this.cacheScope, {
			account: this.account,
			hasLoadedAccount: this.hasLoadedAccount,
			mailboxes: this.mailboxes,
			selectedMailbox: this.selectedMailbox,
			messages: this.messages,
			selectedMessage: this.selectedMessage,
			activeSearchText: this.activeSearchText,
			messagePageIndex: this.messagePageIndex,
			nextCursor: this.nextCursor,
			hasMoreMessages: this.hasMoreMessages,
			messageListCache: this.messageListCache,
			messageDetailCache: this.messageDetailCache
		});
	}

	loadMail = async () => {
		const actorEmail = this.mailActorEmail();
		this.isLoading = !this.hasLoadedAccount && this.messages.length === 0;
		this.isSyncing = true;
		this.errorMessage = '';
		try {
			await loadMailBootstrap(this, this.text);
			this.hasLoadedAccount = true;
			if (!this.account.isConfigured) {
				this.mailboxes = [];
				this.resetMessageList();
				this.persistCache();
				return;
			}
			this.isLoading = false;
			this.persistCache();
			const isDeepLink = this.requestedMessage !== null;
			await Promise.all([loadPageMailboxes(this, this.text), this.loadMessages()]);
			await this.resolveRequestedMessage();
			this.persistCache();
			if (!isDeepLink) {
				for (const candidate of this.visibleMessages().slice(0, 2)) {
					this.prefetchMessage(candidate);
				}
			}
		} catch (error) {
			if (isMailAccessDenied(error) && actorEmail === this.mailActorEmail()) {
				discardDeniedMail(this);
				if (this.cacheScope) clearMailScopeCache(this.cacheScope);
			}
			this.hasLoadedAccount = true;
			this.errorMessage = error instanceof Error ? error.message : this.text.errors.loadMail;
		} finally {
			this.isLoading = false;
			this.isSyncing = false;
		}
	};

	loadMessages = () => loadMessagesPage(this, this.text, false);

	searchMessages = async () => {
		this.requestedMessage = null;
		await loadMessagesPage(this, this.text, { mode: 'cache-first', pageIndex: 0 });
		this.persistCache();
	};

	openMailboxMessage = async (mailbox: string, uid: number) => {
		this.requestMailboxMessage({ mailbox, uid });
		await loadMessagesPage(this, this.text, { mode: 'cache-first', pageIndex: 0 });
		await this.resolveRequestedMessage();
		this.persistCache();
	};

	requestMailboxMessage = (message: RequestedMailMessage) => {
		this.requestedMessage = message;
		this.selectedMailbox = message.mailbox;
		this.searchText = '';
		this.selectedMessage = null;
	};

	private async resolveRequestedMessage() {
		const requested = this.requestedMessage;
		if (!requested) return;
		const actor = this.mailActorEmail();
		const visitedCursors = new Set<string>();
		while (this.requestedMessage === requested && this.selectedMailbox === requested.mailbox && this.mailActorEmail() === actor) {
			if (this.errorMessage) return;
			const message = this.messages.find((candidate) => candidate.mailbox === requested.mailbox && candidate.uid === requested.uid);
			if (message) {
				this.requestedMessage = null;
				this.selectMessage(message);
				return;
			}
			if (!this.canLoadMoreMessages()) {
				this.errorMessage = this.text.errors.messageNotFound;
				return;
			}
			const pageIndex = this.messagePageIndex;
			if (visitedCursors.has(this.nextCursor)) {
				this.errorMessage = this.text.errors.loadMessages;
				return;
			}
			visitedCursors.add(this.nextCursor);
			await this.loadMoreMessages();
			if (this.messagePageIndex === pageIndex) return;
		}
	}

	loadMoreMessages = async () => {
		await loadMessagesPage(this, this.text, { mode: 'cache-first', pageIndex: this.messagePageIndex + 1 });
		this.persistCache();
	};

	setUnreadOnly = (isUnreadOnly: boolean) => setMailPageUnreadOnly(this, this.text, isUnreadOnly);

	selectMailbox = async (mailboxName: string) => {
		this.requestedMessage = null;
		await selectMailPageMailbox(this, this.text, mailboxName);
		this.persistCache();
	};

	selectMessage = (message: MailMessage) => {
		this.requestedMessage = null;
		selectMailPageMessage(this, this.text, message);
		this.persistCache();
	};

	prefetchMessage = (message: MailMessage) => {
		prefetchMessageDetail(this, this.text, message);
	};

	clearSelectedMessage = () => {
		this.requestedMessage = null;
		this.selectedMessage = null;
		this.persistCache();
	};

	markSelectedMessageUnread = async () => {
		const target = this.selectedMessage;
		if (!target) return;
		this.canSelectFirstMessage = false;
		this.selectedMessage = null;
		await setMailMessageRead(this, this.text, target, false);
		this.persistCache();
	};

	openSettings = () => openMailSettings(this);

	openCompose = () => openMailCompose(this);

	openReply = () => openMailReply(this);

	openForward = () => openMailForward(this, this.text);

	saveAccount = async () => {
		await saveMailAccountDraft(this, this.text);
		this.persistCache();
	};

	testAccount = () => testMailAccountDraft(this, this.text);

	sendMessage = () => sendMailComposeDraft(this, this.text);

	moveSelectedMessage = async (target: MailMoveTarget) => {
		await moveSelectedMailMessage(this, this.text, target);
		this.persistCache();
	};

	mailActorEmail() {
		return resolveMailActorEmail(this.account.email, this.accountDraft.email);
	}

	mailErrors(fallback: string) {
		return mailApiErrorMessages(fallback, this.text.errors.serviceUnavailable);
	}

	resetMessageList() {
		this.messages = [];
		this.messageListCache.clear();
		this.messageDetailCache.clear();
		this.selectedMessage = null;
		this.activeSearchText = '';
		this.messagePageIndex = 0;
		this.nextCursor = '';
		this.hasMoreMessages = false;
	}
}
