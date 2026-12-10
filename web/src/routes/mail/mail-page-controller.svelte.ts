import { createScopedCache } from '$lib/cache/scoped-cache';
import { createInFlightPreload, createPersistentCache } from '$lib/cache/persistent-cache';
import { registerSignOutCleanup } from '$lib/sign-out-cleanup';
import { fetchMailBootstrap } from './mail-api';
import {
	createMailMessagePageCacheEntry,
	isWholeMailboxFilter,
	mailMessageListQuery,
	mailMessagePageCacheKey,
	mailMessagePageSize,
	wholeMailboxFilter
} from './mail-message-page-cache';
import { mailPageMessageKey, mergeMessageDetailEnvelope } from './mail-message-detail-cache';
import {
	loadMailAccount,
	loadMailBootstrap,
	openMailSettings,
	saveMailAccountDraft,
	testMailAccountDraft
} from './mail-page-account-actions';
import { openMailCompose, openMailForward, openMailReply, sendMailComposeDraft } from './mail-page-compose-actions';
import {
	fetchMailboxesDeduped,
	fetchMessagePageDeduped,
	hasCachedNextMessagePage,
	loadMessagesPage,
	loadPageMailboxes,
	moveSelectedMailMessage,
	prefetchMailboxPage,
	prefetchMessageDetail,
	refreshShownMessages,
	resetInFlightMailDetailRequests,
	resetInFlightMailListRequests,
	resetPendingReadStates,
	selectMailPageMailbox,
	selectMailPageMessage,
	setMailMessageRead,
	setMailPageUnreadOnly,
	showVisibleMessage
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
	selectedMailboxLabel
} from './mail-page-utils';
import type { MailMoveTarget } from './mail-page-utils';
import type { ComposeDraft, MailAccount, MailAccountDraft, Mailbox, MailMessage } from './mail-types';
import { discardDeniedMail, isMailAccessDenied } from './mail-read-error';
import { createMailboxCountChanges } from './mail-page-mailbox-count-actions';
import { nothingReadInView, visibleMailMessages, type MailReadInView } from './mail-read-in-view';
import { mailRefreshMinimumGapMilliseconds } from '$lib/mail/mail-refresh-timing';
import type { MailComposeFocusField, MailMessagePageCacheEntry, MailPageText, RequestedMailMessage } from './mail-page-controller-types';

const maxPersistedMailboxPages = 6;
const maxPersistedMessageBodies = 12;
const maxPersistedBodyBytes = 64 * 1024;

type MailScopeCache = {
	account: MailAccount;
	hasLoadedAccount: boolean;
	mailboxes: Mailbox[];
	selectedMailbox: string;
	messages: MailMessage[];
	selectedMessage: MailMessage | null;
	activeSearchText: string;
	isUnreadOnly: boolean;
	isShowingUnreadOnly: boolean;
	messagePageIndex: number;
	nextCursor: string;
	hasMoreMessages: boolean;
	messageListCache: Map<string, MailMessagePageCacheEntry>;
	messageDetailCache: Map<string, MailMessage>;
};

type PersistedMailboxPage = {
	mailbox: string;
	messages: MailMessage[];
	nextCursor: string;
};

type PersistedMailBody = {
	key: string;
	message: MailMessage;
};

type PersistedMailSnapshot = {
	account: MailAccount;
	mailboxes: Mailbox[];
	selectedMailbox: string;
	selectedMessageKey: string;
	mailboxPages: PersistedMailboxPage[];
	recentBodies: PersistedMailBody[];
};

const mailCacheByScope = createScopedCache<MailScopeCache>({ maxEntries: 4, clearOnSignOut: false });
const persistedMailSnapshots = createPersistentCache<PersistedMailSnapshot>({
	storagePrefix: 'internkim.mail.snapshot.v2.',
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
			!Array.isArray(snapshot.mailboxPages)
		) {
			return null;
		}
		const mailboxPages = snapshot.mailboxPages.filter(
			(page): page is PersistedMailboxPage =>
				Boolean(page) && typeof page.mailbox === 'string' && Array.isArray(page.messages) && typeof page.nextCursor === 'string'
		);
		const recentBodies = Array.isArray(snapshot.recentBodies)
			? snapshot.recentBodies.filter(
					(entry): entry is PersistedMailBody =>
						Boolean(entry) && typeof entry.key === 'string' && Boolean(entry.message) && typeof entry.message.uid === 'number'
				)
			: [];
		return {
			account: snapshot.account,
			mailboxes: snapshot.mailboxes,
			selectedMailbox: snapshot.selectedMailbox,
			selectedMessageKey: typeof snapshot.selectedMessageKey === 'string' ? snapshot.selectedMessageKey : '',
			mailboxPages,
			recentBodies
		};
	}
});
let mailCacheGeneration = 0;
const mailInFlightPreload = createInFlightPreload<MailScopeCache | null>({ clearOnSignOut: false });

function stripMessageBodies(messages: MailMessage[]): MailMessage[] {
	return messages.slice(0, mailMessagePageSize).map(({ body: _body, bodyHTML: _bodyHTML, ...envelope }) => envelope);
}

function collectPersistedMailboxPages(
	selectedMailbox: string,
	messages: MailMessage[],
	nextCursor: string,
	messageListCache: Map<string, MailMessagePageCacheEntry>
): PersistedMailboxPage[] {
	const pagesByMailbox = new Map<string, PersistedMailboxPage>();
	if (selectedMailbox && messages.length > 0) {
		pagesByMailbox.set(selectedMailbox, {
			mailbox: selectedMailbox,
			messages: stripMessageBodies(messages),
			nextCursor
		});
	}
	const pageZeroEntries = [...messageListCache.values()]
		.filter((entry) => entry.pageIndex === 0 && isWholeMailboxFilter(entry) && entry.messages.length > 0)
		.sort((first, second) => second.fetchedAt - first.fetchedAt);
	for (const entry of pageZeroEntries) {
		if (pagesByMailbox.size >= maxPersistedMailboxPages) break;
		if (pagesByMailbox.has(entry.mailbox)) continue;
		pagesByMailbox.set(entry.mailbox, {
			mailbox: entry.mailbox,
			messages: stripMessageBodies(entry.messages),
			nextCursor: entry.nextCursor
		});
	}
	return [...pagesByMailbox.values()];
}

function collectPersistedBodies(messageDetailCache: Map<string, MailMessage>, selectedMessageKey: string): PersistedMailBody[] {
	const entries = [...messageDetailCache.entries()];
	const prioritized: PersistedMailBody[] = [];
	const pushIfCompact = (key: string, message: MailMessage) => {
		if (prioritized.length >= maxPersistedMessageBodies) return;
		if (message.body === undefined && message.bodyHTML === undefined) return;
		const size = (message.body?.length ?? 0) + (message.bodyHTML?.length ?? 0);
		if (size > maxPersistedBodyBytes) return;
		prioritized.push({ key, message });
	};
	if (selectedMessageKey) {
		const selected = messageDetailCache.get(selectedMessageKey);
		if (selected) pushIfCompact(selectedMessageKey, selected);
	}
	for (let index = entries.length - 1; index >= 0 && prioritized.length < maxPersistedMessageBodies; index -= 1) {
		const [key, message] = entries[index];
		if (key === selectedMessageKey) continue;
		pushIfCompact(key, message);
	}
	return prioritized;
}

function persistMailSnapshot(scope: string, state: MailScopeCache): void {
	if (!scope || !state.account.isConfigured) return;
	const selectedMessageKey = mailPageMessageKey(state.selectedMessage);
	persistedMailSnapshots.set(scope, {
		account: state.account,
		mailboxes: state.mailboxes,
		selectedMailbox: state.selectedMailbox,
		selectedMessageKey,
		mailboxPages: collectPersistedMailboxPages(state.selectedMailbox, state.messages, state.nextCursor, state.messageListCache),
		recentBodies: collectPersistedBodies(state.messageDetailCache, selectedMessageKey)
	});
}

export function clearMailScopeCache(scope?: string): void {
	mailCacheGeneration += 1;
	if (!scope) {
		mailCacheByScope.clear();
		persistedMailSnapshots.clear();
		mailInFlightPreload.invalidate();
		resetInFlightMailListRequests();
		resetInFlightMailDetailRequests();
		resetPendingReadStates();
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
				const errors = { fallback: '', serviceUnavailable: '' };
				const persisted = persistedMailSnapshots.get(scope);
				const initialMailbox = persisted?.selectedMailbox || persisted?.account.defaultMailbox || 'INBOX';
				const query = mailMessageListQuery(initialMailbox, wholeMailboxFilter);

				let bootstrap;
				let mailboxes: Mailbox[] = [];
				let messages: MailMessage[] = [];
				let nextCursor = '';
				let hasFreshMessages = false;

				if (persisted?.account.isConfigured) {
					const actorEmail = resolveMailActorEmail(persisted.account.email, '');
					const [resolvedBootstrap, resolvedMailboxes, resolvedMessages] = await Promise.all([
						fetchMailBootstrap(query, errors),
						fetchMailboxesDeduped(actorEmail, errors).catch(() => persisted.mailboxes),
						fetchMessagePageDeduped(actorEmail, initialMailbox, wholeMailboxFilter, 0, '', errors).catch(() => null)
					]);
					bootstrap = resolvedBootstrap;
					mailboxes = resolvedMailboxes;
					if (resolvedMessages) {
						messages = resolvedMessages.messages;
						nextCursor = resolvedMessages.nextCursor;
						hasFreshMessages = true;
					}
				} else {
					bootstrap = await fetchMailBootstrap(query, errors);
					const bootstrappedAccount = { ...emptyMailAccount, ...bootstrap.account };
					if (bootstrappedAccount.isConfigured) {
						const targetMailbox = bootstrappedAccount.defaultMailbox || 'INBOX';
						const actorEmail = resolveMailActorEmail(bootstrappedAccount.email, '');
						const [resolvedMailboxes, resolvedMessages] = await Promise.all([
							bootstrap.hasCachedMailboxes ? Promise.resolve(bootstrap.mailboxes) : fetchMailboxesDeduped(actorEmail, errors).catch(() => []),
							bootstrap.hasCachedMessages
								? Promise.resolve({ messages: bootstrap.messages, nextCursor: bootstrap.nextCursor })
								: fetchMessagePageDeduped(actorEmail, targetMailbox, wholeMailboxFilter, 0, '', errors).catch(() => null)
						]);
						mailboxes = resolvedMailboxes;
						if (resolvedMessages) {
							messages = resolvedMessages.messages;
							nextCursor = resolvedMessages.nextCursor;
							hasFreshMessages = !bootstrap.hasCachedMessages;
						}
					}
				}

				if (generation !== mailCacheGeneration || mailCacheByScope.get(scope)) return mailCacheByScope.get(scope) ?? null;
				const account = { ...emptyMailAccount, ...bootstrap.account };
				const selectedMailbox = persisted?.selectedMailbox || account.defaultMailbox || 'INBOX';
				const messageListCache = new Map<string, MailMessagePageCacheEntry>();
				const messageDetailCache = new Map<string, MailMessage>();

				if (persisted && account.isConfigured) {
					for (const entry of persisted.recentBodies) {
						messageDetailCache.set(entry.key, entry.message);
					}
					const actorEmail = resolveMailActorEmail(account.email, '');
					for (const page of persisted.mailboxPages) {
						const key = mailMessagePageCacheKey(actorEmail, page.mailbox, wholeMailboxFilter, 0);
						messageListCache.set(key, {
							...createMailMessagePageCacheEntry({
								actorEmail,
								mailbox: page.mailbox,
								...wholeMailboxFilter,
								pageIndex: 0,
								cursor: '',
								messages: page.messages,
								nextCursor: page.nextCursor
							}),
							fetchedAt: 0
						});
					}
				}

				if (account.isConfigured && (hasFreshMessages || bootstrap.hasCachedMessages)) {
					const actorEmail = resolveMailActorEmail(account.email, '');
					const pageEntry = createMailMessagePageCacheEntry({
						actorEmail,
						mailbox: selectedMailbox,
						...wholeMailboxFilter,
						pageIndex: 0,
						cursor: '',
						messages,
						nextCursor
					});
					if (!hasFreshMessages) pageEntry.fetchedAt = 0;
					messageListCache.set(mailMessagePageCacheKey(actorEmail, selectedMailbox, wholeMailboxFilter, 0), pageEntry);
				}

				const cached: MailScopeCache = {
					account,
					hasLoadedAccount: true,
					mailboxes: account.isConfigured ? mailboxes : [],
					selectedMailbox,
					messages: account.isConfigured ? messages : [],
					selectedMessage: null,
					activeSearchText: '',
					isUnreadOnly: false,
					isShowingUnreadOnly: false,
					messagePageIndex: 0,
					nextCursor: account.isConfigured ? nextCursor : '',
					hasMoreMessages: account.isConfigured && nextCursor !== '',
					messageListCache,
					messageDetailCache
				};
				mailCacheByScope.set(scope, cached);
				persistMailSnapshot(scope, cached);
				return cached;
			} catch {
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
	isShowingUnreadOnly = $state(false);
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
	readInView = $state<MailReadInView>(nothingReadInView);
	mailboxCountChanges = createMailboxCountChanges();
	private lastRefreshedAt = 0;
	private backgroundRefresh: Promise<void> | null = null;
	private isBackgroundRefreshWanted = false;

	constructor(
		private readonly text: MailPageText,
		private readonly cacheScope = ''
	) {
		const cached = cacheScope ? mailCacheByScope.get(cacheScope) : undefined;
		if (cached) {
			this.applyScopeCache(cached);
		} else if (cacheScope) {
			const persisted = persistedMailSnapshots.get(cacheScope);
			if (persisted) {
				this.applyPersistedSnapshot(persisted);
			}
		}
	}

	private applyScopeCache(cached: MailScopeCache): void {
		this.account = cached.account;
		this.accountDraft = createMailAccountDraft(cached.account);
		this.hasLoadedAccount = cached.hasLoadedAccount;
		this.mailboxes = cached.mailboxes;
		this.selectedMailbox = cached.selectedMailbox;
		this.messages = cached.messages;
		this.selectedMessage = cached.selectedMessage;
		this.activeSearchText = cached.activeSearchText;
		this.isUnreadOnly = cached.isUnreadOnly;
		this.isShowingUnreadOnly = cached.isShowingUnreadOnly;
		this.messagePageIndex = cached.messagePageIndex;
		this.nextCursor = cached.nextCursor;
		this.hasMoreMessages = cached.hasMoreMessages;
		this.messageListCache = cached.messageListCache;
		this.messageDetailCache = cached.messageDetailCache;
	}

	private applyPersistedSnapshot(persisted: PersistedMailSnapshot): void {
		this.account = persisted.account;
		this.accountDraft = createMailAccountDraft(persisted.account);
		this.hasLoadedAccount = true;
		this.mailboxes = persisted.mailboxes;
		this.selectedMailbox = persisted.selectedMailbox || persisted.account.defaultMailbox || 'INBOX';
		const actorEmail = resolveMailActorEmail(persisted.account.email, '');
		for (const page of persisted.mailboxPages) {
			const key = mailMessagePageCacheKey(actorEmail, page.mailbox, wholeMailboxFilter, 0);
			this.messageListCache.set(key, {
				...createMailMessagePageCacheEntry({
					actorEmail,
					mailbox: page.mailbox,
					...wholeMailboxFilter,
					pageIndex: 0,
					cursor: '',
					messages: page.messages,
					nextCursor: page.nextCursor
				}),
				fetchedAt: 0
			});
		}
		for (const entry of persisted.recentBodies) {
			this.messageDetailCache.set(entry.key, entry.message);
		}
		const activePage = persisted.mailboxPages.find((page) => page.mailbox === this.selectedMailbox) ?? persisted.mailboxPages[0];
		if (activePage) {
			this.messages = activePage.messages;
			this.nextCursor = activePage.nextCursor;
			this.hasMoreMessages = activePage.nextCursor !== '';
			const restoredSelection =
				activePage.messages.find((candidate) => mailPageMessageKey(candidate) === persisted.selectedMessageKey) ??
				activePage.messages[0] ??
				null;
			if (restoredSelection) {
				const cachedDetail = this.messageDetailCache.get(mailPageMessageKey(restoredSelection));
				this.selectedMessage = cachedDetail ? mergeMessageDetailEnvelope(cachedDetail, restoredSelection) : restoredSelection;
			}
		}
	}

	pageMailboxes = () => displayedMailboxes(this.account, this.mailboxes, defaultMailboxes(this.text));
	moveTargets = () => availableMailMoveTargets(this.pageMailboxes());
	visibleMessages = () => visibleMailMessages(this);
	canLoadMoreMessages = () => this.hasMoreMessages || hasCachedNextMessagePage(this);
	selectedMessageBody = () => mailMessageBody(this.selectedMessage);
	selectedMessageBodyHTML = () => mailMessageBodyHTML(this.selectedMessage);
	selectedMailboxLabel = () => selectedMailboxLabel(this.pageMailboxes(), this.selectedMailbox, this.text);
	onCacheUpdated = () => this.persistCache();

	private persistCache(): void {
		if (!this.cacheScope || !this.hasLoadedAccount) return;
		const snapshot: MailScopeCache = {
			account: this.account,
			hasLoadedAccount: this.hasLoadedAccount,
			mailboxes: this.mailboxes,
			selectedMailbox: this.selectedMailbox,
			messages: this.messages,
			selectedMessage: this.selectedMessage,
			activeSearchText: this.activeSearchText,
			isUnreadOnly: this.isUnreadOnly,
			isShowingUnreadOnly: this.isShowingUnreadOnly,
			messagePageIndex: this.messagePageIndex,
			nextCursor: this.nextCursor,
			hasMoreMessages: this.hasMoreMessages,
			messageListCache: this.messageListCache,
			messageDetailCache: this.messageDetailCache
		};
		mailCacheByScope.set(this.cacheScope, snapshot);
		if (isWholeMailboxFilter({ searchText: this.activeSearchText, isUnreadOnly: this.isShowingUnreadOnly })) {
			persistMailSnapshot(this.cacheScope, snapshot);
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
				!this.requestedMessage &&
				!this.searchText.trim() &&
				!this.isUnreadOnly &&
				(this.selectedMailbox === '' || this.selectedMailbox === 'INBOX');
			const inFlight = canReuseInFlightPreload ? mailInFlightPreload.current(this.cacheScope) : undefined;
			const preloaded = inFlight ? await inFlight : null;
			const isDeepLink = this.requestedMessage !== null;

			if (preloaded) {
				this.applyScopeCache(preloaded);
				if (!this.account.isConfigured) {
					this.mailboxes = [];
					this.resetMessageList();
					this.persistCache();
					return;
				}
				this.isLoading = false;
				const preloadedPage = this.messageListCache.get(
					mailMessagePageCacheKey(this.mailActorEmail(), this.selectedMailbox, wholeMailboxFilter, 0)
				);
				if (preloadedPage && preloadedPage.fetchedAt > 0 && this.mailboxes.length > 0) {
					showVisibleMessage(this, this.text);
					this.persistCache();
					this.prefetchInitialMessages();
					return;
				}
				await Promise.all([loadPageMailboxes(this, this.text), this.loadMessages()]);
			} else if (this.hasLoadedAccount && this.account.isConfigured) {
				this.isLoading = false;
				await Promise.all([
					loadMailAccount(this, this.text),
					loadPageMailboxes(this, this.text),
					this.loadMessages()
				]);
				if (!this.account.isConfigured) {
					this.mailboxes = [];
					this.resetMessageList();
					this.persistCache();
					return;
				}
			} else {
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
				await Promise.all([loadPageMailboxes(this, this.text), this.loadMessages()]);
			}

			await this.resolveRequestedMessage();
			this.persistCache();
			if (!isDeepLink) {
				this.prefetchInitialMessages();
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
			this.lastRefreshedAt = Date.now();
		}
	};

	refreshInBackground = (): Promise<void> => {
		if (!this.hasLoadedAccount || !this.account.isConfigured || this.isSyncing) return Promise.resolve();
		if (this.backgroundRefresh) {
			this.isBackgroundRefreshWanted = true;
			return this.backgroundRefresh;
		}
		this.backgroundRefresh = this.refreshUntilSettled().finally(() => {
			this.backgroundRefresh = null;
		});
		return this.backgroundRefresh;
	};

	private async refreshUntilSettled(): Promise<void> {
		do {
			this.isBackgroundRefreshWanted = false;
			await this.refreshOnce();
		} while (this.isBackgroundRefreshWanted);
	}

	private async refreshOnce(): Promise<void> {
		this.lastRefreshedAt = Date.now();
		try {
			await Promise.all([loadPageMailboxes(this, this.text), refreshShownMessages(this, this.text)]);
			this.persistCache();
		} catch (failure) {
			console.warn('mail did not refresh in the background', failure);
		}
	}

	refreshInBackgroundIfStale = () => {
		if (Date.now() - this.lastRefreshedAt < mailRefreshMinimumGapMilliseconds) return;
		void this.refreshInBackground();
	};

	private prefetchInitialMessages(): void {
		for (const candidate of this.visibleMessages().slice(0, 3)) {
			this.prefetchMessage(candidate);
		}
	}

	private prefetchAdjacentMessage(message: MailMessage): void {
		const visible = this.visibleMessages();
		const targetKey = mailPageMessageKey(message);
		const index = visible.findIndex((candidate) => mailPageMessageKey(candidate) === targetKey);
		if (index < 0) return;
		const next = visible[index + 1];
		if (next) this.prefetchMessage(next);
	}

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
				selectMailPageMessage(this, this.text, message);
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

	setUnreadOnly = async (isUnreadOnly: boolean) => {
		await setMailPageUnreadOnly(this, this.text, isUnreadOnly);
		this.persistCache();
	};

	selectMailbox = async (mailboxName: string) => {
		this.requestedMessage = null;
		await selectMailPageMailbox(this, this.text, mailboxName);
		this.persistCache();
	};

	prefetchMailbox = (mailboxName: string) => {
		prefetchMailboxPage(this, this.text, mailboxName);
	};

	selectMessage = (message: MailMessage) => {
		this.requestedMessage = null;
		selectMailPageMessage(this, this.text, message);
		this.prefetchAdjacentMessage(message);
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
		this.isShowingUnreadOnly = false;
		this.messagePageIndex = 0;
		this.nextCursor = '';
		this.hasMoreMessages = false;
	}
}
