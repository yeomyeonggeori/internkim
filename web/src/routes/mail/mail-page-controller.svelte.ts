import { createScopedCache } from '$lib/cache/scoped-cache';
import { createInFlightPreload, createPersistentCache } from '$lib/cache/persistent-cache';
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

type PersistedMailSnapshot = {
	account: MailAccount;
	mailboxes: Mailbox[];
	selectedMailbox: string;
	messages: MailMessage[];
	nextCursor: string;
	hasMoreMessages: boolean;
};

const mailCacheByScope = createScopedCache<MailScopeCache>({ maxEntries: 4, clearOnSignOut: false });
const persistedMailSnapshots = createPersistentCache<PersistedMailSnapshot>({
	storagePrefix: 'internkim.mail.snapshot.v1.',
	maxEntries: 2,
	ttlMs: 24 * 60 * 60 * 1000,
	clearOnSignOut: false,
	validate(raw): PersistedMailSnapshot | null {
		if (!raw || typeof raw !== 'object') return null;
		const snapshot = raw as Partial<PersistedMailSnapshot>;
		if (
			!snapshot.account ||
			typeof snapshot.account.email !== 'string' ||
			!Array.isArray(snapshot.mailboxes) ||
			typeof snapshot.selectedMailbox !== 'string' ||
			!Array.isArray(snapshot.messages)
		) {
			return null;
		}
		return {
			account: snapshot.account,
			mailboxes: snapshot.mailboxes,
			selectedMailbox: snapshot.selectedMailbox,
			messages: snapshot.messages,
			nextCursor: typeof snapshot.nextCursor === 'string' ? snapshot.nextCursor : '',
			hasMoreMessages: Boolean(snapshot.hasMoreMessages)
		};
	}
});
let mailCacheGeneration = 0;
const mailInFlightPreload = createInFlightPreload<MailScopeCache | null>({ clearOnSignOut: false });

function stripMessageBodies(messages: MailMessage[]): MailMessage[] {
	return messages.slice(0, mailMessagePageSize).map(({ body: _body, bodyHTML: _bodyHTML, ...envelope }) => envelope);
}

export function clearMailScopeCache(scope?: string): void {
	mailCacheGeneration += 1;
	if (!scope) {
		mailCacheByScope.clear();
		persistedMailSnapshots.clear();
		mailInFlightPreload.invalidate();
		return;
	}
	mailCacheByScope.delete(scope);
	persistedMailSnapshots.delete(scope);
	mailInFlightPreload.invalidate(scope);
}

export function preloadMailScope(scope: string): Promise<void> {
	if (!scope || mailCacheByScope.get(scope)) return Promise.resolve();
	const generation = mailCacheGeneration;
	return mailInFlightPreload
		.start(scope, async (): Promise<MailScopeCache | null> => {
			try {
				const query = new URLSearchParams({ mailbox: 'INBOX', limit: String(mailMessagePageSize) });
				const bootstrap = await fetchMailBootstrap(query, { fallback: '', serviceUnavailable: '' });
				if (generation !== mailCacheGeneration || mailCacheByScope.get(scope)) return mailCacheByScope.get(scope) ?? null;
				const account = { ...emptyMailAccount, ...bootstrap.account };
				const selectedMailbox = account.defaultMailbox || 'INBOX';
				const mailboxes = account.isConfigured && bootstrap.hasCachedMailboxes ? bootstrap.mailboxes : [];
				const messages = account.isConfigured && bootstrap.hasCachedMessages ? bootstrap.messages : [];
				const nextCursor = account.isConfigured && bootstrap.hasCachedMessages ? bootstrap.nextCursor : '';
				const cached: MailScopeCache = {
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
				};
				mailCacheByScope.set(scope, cached);
				if (account.isConfigured) {
					persistedMailSnapshots.set(scope, {
						account,
						mailboxes,
						selectedMailbox,
						messages: stripMessageBodies(messages),
						nextCursor,
						hasMoreMessages: nextCursor !== ''
					});
				}
				return cached;
			} catch {
				// Best-effort hover preload; mount-time loadMail handles visible errors.
				return null;
			}
		})
		.then(() => undefined);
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
		} else if (cacheScope) {
			const persisted = persistedMailSnapshots.get(cacheScope);
			if (persisted) {
				this.account = persisted.account;
				this.accountDraft = createMailAccountDraft(persisted.account);
				this.hasLoadedAccount = true;
				this.mailboxes = persisted.mailboxes;
				this.selectedMailbox = persisted.selectedMailbox;
				this.messages = persisted.messages;
				this.nextCursor = persisted.nextCursor;
				this.hasMoreMessages = persisted.hasMoreMessages;
			}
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
		if (this.account.isConfigured && !this.activeSearchText) {
			persistedMailSnapshots.set(this.cacheScope, {
				account: this.account,
				mailboxes: this.mailboxes,
				selectedMailbox: this.selectedMailbox,
				messages: stripMessageBodies(this.messages),
				nextCursor: this.nextCursor,
				hasMoreMessages: this.hasMoreMessages
			});
		}
	}

	loadMail = async () => {
		const actorEmail = this.mailActorEmail();
		this.isLoading = !this.hasLoadedAccount && this.messages.length === 0;
		this.isSyncing = true;
		this.errorMessage = '';
		try {
			const canReuseInFlightPreload =
				Boolean(this.cacheScope) &&
				!this.hasLoadedAccount &&
				!this.requestedMessage &&
				!this.searchText.trim() &&
				(this.selectedMailbox === '' || this.selectedMailbox === 'INBOX');
			const inFlight = canReuseInFlightPreload ? mailInFlightPreload.current(this.cacheScope) : undefined;
			const preloaded = inFlight ? await inFlight : null;
			if (preloaded) {
				this.account = preloaded.account;
				this.accountDraft = createMailAccountDraft(preloaded.account);
				this.mailboxes = preloaded.mailboxes;
				this.selectedMailbox = preloaded.selectedMailbox;
				this.messages = preloaded.messages;
				this.nextCursor = preloaded.nextCursor;
				this.hasMoreMessages = preloaded.hasMoreMessages;
			} else {
				await loadMailBootstrap(this, this.text);
			}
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
