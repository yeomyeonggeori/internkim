import { userFacingFailure } from '$lib/user-facing-failure';
import { fetchMailMessages } from './mail-api';
import { mergeMessageDetailCache } from './mail-message-detail-cache';
import {
	createMailMessagePageCacheEntry,
	isFreshMessagePage,
	mailMessageListQuery,
	mailMessageListScope,
	mailMessagePageCacheKey,
	mailMessagePageCursor,
	messagesThroughPage,
	normalizeMailMessagePageCacheActorEmail
} from './mail-message-page-cache';
import type {
	MailMessageListFetchResult,
	MailMessageListFilter,
	MailMessagePageCacheEntry,
	MailPageControllerState,
	MailPageText
} from './mail-page-controller-types';
import type { MailMessage } from './mail-types';
import { resetInFlightMailboxLists } from './mail-page-mailbox-count-actions';
import { mailReadInView, withMessagesReadInView } from './mail-read-in-view';
import { showVisibleMessage } from './mail-page-message-detail-actions';
import { mailMessageChangesOf } from './mail-message-changes';
import { discardDeniedMail, isMailAccessDenied } from './mail-read-error';

type MailMessagePageLoadOptions = {
	mode: 'cache-first' | 'revalidate' | 'force';
	pageIndex?: number;
};

const inFlightMessagePages = new Map<string, Promise<MailMessageListFetchResult>>();

function messagePageFlightKey(actorEmail: string, mailbox: string, filter: MailMessageListFilter, pageIndex: number, cursor: string) {
	return `${mailMessagePageCacheKey(actorEmail, mailbox, filter, pageIndex)}\u0000${cursor}`;
}

export function resetInFlightMailListRequests(): void {
	resetInFlightMailboxLists();
	inFlightMessagePages.clear();
}

export async function fetchMessagePageDeduped(
	actorEmail: string,
	mailbox: string,
	filter: MailMessageListFilter,
	pageIndex: number,
	cursor: string,
	errors: { fallback: string; serviceUnavailable: string }
): Promise<MailMessageListFetchResult> {
	const flightKey = messagePageFlightKey(actorEmail, mailbox, filter, pageIndex, cursor);
	const existing = inFlightMessagePages.get(flightKey);
	if (existing) return existing;
	const request = mailMessageChangesOf(actorEmail)
		.asking(() => fetchMailMessages(mailMessageListQuery(mailbox, filter, cursor), errors), (result) => result.messages ?? [])
		.then(({ answer, items }) => ({ ...answer, messages: items }))
		.finally(() => {
			if (inFlightMessagePages.get(flightKey) === request) inFlightMessagePages.delete(flightKey);
		});
	inFlightMessagePages.set(flightKey, request);
	return request;
}

export function requestedMessageListFilter(controller: MailPageControllerState): MailMessageListFilter {
	return { searchText: controller.searchText.trim(), isUnreadOnly: controller.isUnreadOnly };
}

function shownMessageListFilter(controller: MailPageControllerState): MailMessageListFilter {
	return { searchText: controller.activeSearchText, isUnreadOnly: controller.isShowingUnreadOnly };
}

function isSameMessageListFilter(first: MailMessageListFilter, second: MailMessageListFilter) {
	return first.searchText === second.searchText && first.isUnreadOnly === second.isUnreadOnly;
}

export function prefetchMailboxPage(controller: MailPageControllerState, text: MailPageText, mailboxName: string): void {
	if (!controller.account.isConfigured || !mailboxName || controller.selectedMailbox === mailboxName) return;
	const actorEmail = controller.mailActorEmail();
	const filter = requestedMessageListFilter(controller);
	const cacheKey = mailMessagePageCacheKey(actorEmail, mailboxName, filter, 0);
	const cachedPage = controller.messageListCache.get(cacheKey);
	if (cachedPage && isFreshMessagePage(cachedPage)) return;
	const normalizedActor = normalizeMailMessagePageCacheActorEmail(actorEmail);
	void fetchMessagePageDeduped(actorEmail, mailboxName, filter, 0, '', controller.mailErrors(text.errors.loadMessages))
		.then((result) => {
			if (normalizeMailMessagePageCacheActorEmail(controller.mailActorEmail()) !== normalizedActor) return;
			const page = createMailMessagePageCacheEntry({
				actorEmail,
				mailbox: mailboxName,
				...filter,
				pageIndex: 0,
				cursor: '',
				messages: result.messages ?? [],
				nextCursor: result.nextCursor ?? ''
			});
			controller.messageListCache.set(cacheKey, page);
			controller.onCacheUpdated?.();
		})
		.catch(() => {});
}

export async function loadMessagesPage(controller: MailPageControllerState, text: MailPageText, loadOptions: boolean | MailMessagePageLoadOptions = { mode: 'force' }) {
	if (!controller.account.isConfigured) return;
	const options = normalizeMessagePageLoadOptions(controller, loadOptions);
	const actorEmail = controller.mailActorEmail();
	const mailbox = controller.selectedMailbox;
	const filter = requestedMessageListFilter(controller);
	const pageIndex = resolvedMessagePageIndex(controller, filter, options.pageIndex);
	controller.readInView = mailReadInView.forgetOutside(controller.readInView, mailMessageListScope(actorEmail, mailbox, filter));
	const cacheKey = mailMessagePageCacheKey(actorEmail, mailbox, filter, pageIndex);
	const cachedPage = controller.messageListCache.get(cacheKey);
	if (options.mode !== 'force' && cachedPage) {
		const isFreshPage = isFreshMessagePage(cachedPage);
		applyMessagePage(controller, text, cachedPage);
		if (options.mode === 'cache-first' && isFreshPage) return;
	}
	const cursor = mailMessagePageCursor(controller.messageListCache, actorEmail, mailbox, filter, pageIndex, cachedPage);
	if (pageIndex > 0 && !cursor) return;
	const requestID = nextMessageListRequestID(controller);
	prepareMessagePageLoading(controller, mailbox, filter, pageIndex, cachedPage);
	controller.errorMessage = '';
	try {
		const result = await fetchMessagePageDeduped(
			actorEmail,
			mailbox,
			filter,
			pageIndex,
			cursor,
			controller.mailErrors(text.errors.loadMessages)
		);
		if (!isCurrentMessageListRequest(controller, requestID, actorEmail, mailbox, filter, pageIndex)) return;
		const page = createMailMessagePageCacheEntry({
			actorEmail,
			mailbox,
			...filter,
			pageIndex,
			cursor,
			messages: result.messages ?? [],
			nextCursor: result.nextCursor ?? ''
		});
		controller.messageListCache.set(cacheKey, page);
		applyMessagePage(controller, text, page);
		controller.onCacheUpdated?.();
	} catch (error) {
		if (!isCurrentMessageListRequest(controller, requestID, actorEmail, mailbox, filter, pageIndex)) return;
		if (isMailAccessDenied(error)) {
			discardDeniedMail(controller);
			controller.errorMessage = userFacingFailure('Loading the mail list was denied', error, { failed: text.errors.loadMessages });
			return;
		}
		if (pageIndex > 0 && !cachedPage) {
			showNextPageFailed(controller, pageIndex, cursor);
			return;
		}
		controller.nextCursor = cachedPage?.nextCursor ?? '';
		controller.hasMoreMessages = Boolean(cachedPage?.nextCursor);
		controller.isLoadingMessages = false;
		controller.errorMessage = userFacingFailure('Loading the mail list failed', error, { failed: text.errors.loadMessages });
	}
}

export async function loadNextMessagePage(controller: MailPageControllerState, text: MailPageText) {
	if (controller.isLoadingNextPage || !controller.hasMoreMessages) return;
	controller.isLoadingNextPage = true;
	try {
		await loadMessagesPage(controller, text, { mode: 'cache-first', pageIndex: controller.messagePageIndex + 1 });
	} finally {
		controller.isLoadingNextPage = false;
	}
}

function showNextPageFailed(controller: MailPageControllerState, failedPageIndex: number, cursor: string) {
	controller.messagePageIndex = failedPageIndex - 1;
	controller.nextCursor = cursor;
	controller.hasMoreMessages = true;
	controller.hasNextPageFailed = true;
	controller.isLoadingMessages = false;
}

export async function refreshShownMessages(controller: MailPageControllerState, text: MailPageText) {
	if (!controller.account.isConfigured || controller.isLoadingMessages) return;
	const actorEmail = controller.mailActorEmail();
	const mailbox = controller.selectedMailbox;
	const filter = shownMessageListFilter(controller);
	if (!isSameMessageListFilter(filter, requestedMessageListFilter(controller))) return;
	const requestID = controller.messageListRequestID;
	const pageIndex = controller.messagePageIndex;
	const result = await fetchMessagePageDeduped(actorEmail, mailbox, filter, 0, '', controller.mailErrors(text.errors.loadMessages));
	if (!isCurrentMessageListRequest(controller, requestID, actorEmail, mailbox, filter, pageIndex)) return;
	const cacheKey = mailMessagePageCacheKey(actorEmail, mailbox, filter, 0);
	const refreshedPage = createMailMessagePageCacheEntry({
		actorEmail,
		mailbox,
		...filter,
		pageIndex: 0,
		cursor: '',
		messages: result.messages ?? [],
		nextCursor: result.nextCursor ?? ''
	});
	const page = pageIndex > 0 ? keepingLaterPagesReachable(refreshedPage, controller.messageListCache.get(cacheKey)) : refreshedPage;
	controller.messageListCache.set(cacheKey, page);
	mergeMessageDetailCache(controller.messageDetailCache, page.messages);
	controller.messages = shownPageMessages(controller, actorEmail, mailbox, filter, pageIndex);
	if (pageIndex === 0) {
		controller.nextCursor = page.nextCursor;
		controller.hasMoreMessages = page.nextCursor !== '';
	}
	controller.onCacheUpdated?.();
}

function keepingLaterPagesReachable(refreshedPage: MailMessagePageCacheEntry, previousPage: MailMessagePageCacheEntry | undefined): MailMessagePageCacheEntry {
	if (!previousPage) return refreshedPage;
	const oldestRefreshedUID = Math.min(...refreshedPage.messages.map((message) => message.uid));
	const pushedDown = previousPage.messages.filter((message) => message.uid < oldestRefreshedUID);
	return { ...refreshedPage, messages: [...refreshedPage.messages, ...pushedDown], nextCursor: previousPage.nextCursor };
}

function shownPageMessages(
	controller: MailPageControllerState,
	actorEmail: string,
	mailbox: string,
	filter: MailMessageListFilter,
	pageIndex: number
): MailMessage[] {
	const messages = messagesThroughPage(controller.messageListCache, actorEmail, mailbox, filter, pageIndex);
	if (!filter.isUnreadOnly) return messages;
	return withMessagesReadInView(messages, mailReadInView.itemsIn(controller.readInView, mailMessageListScope(actorEmail, mailbox, filter)));
}

export function selectMailPageMailbox(controller: MailPageControllerState, text: MailPageText, mailboxName: string) {
	if (controller.selectedMailbox === mailboxName) return Promise.resolve();
	controller.selectedMailbox = mailboxName;
	return loadMessagesPage(controller, text, { mode: 'cache-first', pageIndex: 0 });
}

export function setMailPageUnreadOnly(controller: MailPageControllerState, text: MailPageText, isUnreadOnly: boolean) {
	if (controller.isUnreadOnly === isUnreadOnly) return Promise.resolve();
	controller.isUnreadOnly = isUnreadOnly;
	controller.requestedMessage = null;
	return loadMessagesPage(controller, text, { mode: 'revalidate', pageIndex: 0 });
}

function nextMessageListRequestID(controller: MailPageControllerState) {
	controller.messageListRequestID += 1;
	return controller.messageListRequestID;
}

function isCurrentMessageListRequest(
	controller: MailPageControllerState,
	requestID: number,
	actorEmail: string,
	mailbox: string,
	filter: MailMessageListFilter,
	pageIndex: number
) {
	return (
		controller.messageListRequestID === requestID &&
		normalizeMailMessagePageCacheActorEmail(controller.mailActorEmail()) === normalizeMailMessagePageCacheActorEmail(actorEmail) &&
		controller.selectedMailbox === mailbox &&
		isSameMessageListFilter(shownMessageListFilter(controller), filter) &&
		controller.messagePageIndex === pageIndex
	);
}

function normalizeMessagePageLoadOptions(controller: MailPageControllerState, loadOptions: boolean | MailMessagePageLoadOptions): MailMessagePageLoadOptions {
	if (typeof loadOptions !== 'boolean') return loadOptions;
	return loadOptions ? { mode: 'cache-first', pageIndex: controller.messagePageIndex + 1 } : { mode: 'force' };
}

function resolvedMessagePageIndex(controller: MailPageControllerState, filter: MailMessageListFilter, pageIndex: number | undefined) {
	if (!isSameMessageListFilter(filter, shownMessageListFilter(controller))) return 0;
	return Math.max(0, pageIndex ?? controller.messagePageIndex);
}

function prepareMessagePageLoading(
	controller: MailPageControllerState,
	mailbox: string,
	filter: MailMessageListFilter,
	pageIndex: number,
	cachedPage: MailMessagePageCacheEntry | undefined
) {
	const shouldKeepMessages = pageIndex > 0 || Boolean(cachedPage) || isCurrentVisiblePage(controller, mailbox, filter, pageIndex);
	controller.activeSearchText = filter.searchText;
	controller.isShowingUnreadOnly = filter.isUnreadOnly;
	controller.messagePageIndex = pageIndex;
	controller.nextCursor = cachedPage?.nextCursor ?? '';
	controller.hasMoreMessages = Boolean(cachedPage?.nextCursor);
	controller.hasNextPageFailed = false;
	controller.isLoadingMessages = true;
	if (shouldKeepMessages) return;
	controller.messages = [];
	controller.selectedMessage = null;
}

function isCurrentVisiblePage(controller: MailPageControllerState, mailbox: string, filter: MailMessageListFilter, pageIndex: number) {
	if (controller.messagePageIndex !== pageIndex) return false;
	if (!isSameMessageListFilter(shownMessageListFilter(controller), filter)) return false;
	if (!controller.messages.length) return true;
	return controller.messages.every((message) => message.mailbox === mailbox);
}

function applyMessagePage(controller: MailPageControllerState, text: MailPageText, page: MailMessagePageCacheEntry) {
	controller.activeSearchText = page.searchText;
	controller.isShowingUnreadOnly = page.isUnreadOnly;
	controller.messagePageIndex = page.pageIndex;
	controller.nextCursor = page.nextCursor;
	controller.hasMoreMessages = page.nextCursor !== '';
	mergeMessageDetailCache(controller.messageDetailCache, page.messages);
	controller.messages = shownPageMessages(controller, page.actorEmail, page.mailbox, page, page.pageIndex);
	if (controller.requestedMessage) {
		controller.selectedMessage = null;
		controller.errorMessage = '';
		controller.isLoadingMessages = false;
		return;
	}
	controller.errorMessage = '';
	controller.isLoadingMessages = false;
	showVisibleMessage(controller, text);
}
