import type { MailMessageListFilter, MailMessagePageCacheEntry } from './mail-page-controller-types';
import type { MailMessage } from './mail-types';
import { mailMessageKey } from './mail-message-utils';

export const mailMessagePageSize = 25;
export const mailMessagePageCacheFreshMilliseconds = 30_000;

export const wholeMailboxFilter: MailMessageListFilter = { searchText: '', isUnreadOnly: false };

export function isWholeMailboxFilter(filter: MailMessageListFilter) {
	return filter.searchText === '' && !filter.isUnreadOnly;
}

export function normalizeMailMessagePageCacheActorEmail(actorEmail: string) {
	return actorEmail.trim().toLowerCase();
}

export function mailMessageListScope(actorEmail: string, mailbox: string, filter: MailMessageListFilter) {
	const readFilter = filter.isUnreadOnly ? 'unread' : 'all';
	return `${normalizeMailMessagePageCacheActorEmail(actorEmail)}\u0000${mailbox}\u0000${filter.searchText}\u0000${readFilter}`;
}

export function mailMessagePageCacheKey(actorEmail: string, mailbox: string, filter: MailMessageListFilter, pageIndex: number) {
	return `${mailMessageListScope(actorEmail, mailbox, filter)}\u0000${pageIndex}`;
}

export function mailMessageListQuery(mailbox: string, filter: MailMessageListFilter, cursor = '') {
	const query = new URLSearchParams({ mailbox, limit: String(mailMessagePageSize) });
	if (filter.searchText) query.set('query', filter.searchText);
	if (filter.isUnreadOnly) query.set('unreadOnly', 'true');
	if (cursor) query.set('cursor', cursor);
	return query;
}

export function createMailMessagePageCacheEntry(input: MailMessageListFilter & {
	actorEmail: string;
	mailbox: string;
	pageIndex: number;
	cursor: string;
	messages: MailMessage[];
	nextCursor: string;
}): MailMessagePageCacheEntry {
	return {
		actorEmail: normalizeMailMessagePageCacheActorEmail(input.actorEmail),
		mailbox: input.mailbox,
		searchText: input.searchText,
		isUnreadOnly: input.isUnreadOnly,
		pageIndex: input.pageIndex,
		cursor: input.cursor,
		messages: input.messages,
		nextCursor: input.nextCursor,
		fetchedAt: Date.now()
	};
}

export function isFreshMessagePage(page: MailMessagePageCacheEntry) {
	return Date.now() - page.fetchedAt < mailMessagePageCacheFreshMilliseconds;
}

export function mailMessagePageCursor(
	pages: Map<string, MailMessagePageCacheEntry>,
	actorEmail: string,
	mailbox: string,
	filter: MailMessageListFilter,
	pageIndex: number,
	cachedPage: MailMessagePageCacheEntry | undefined
) {
	if (pageIndex === 0) return '';
	if (cachedPage) return cachedPage.cursor;
	const previousPage = pages.get(mailMessagePageCacheKey(actorEmail, mailbox, filter, pageIndex - 1));
	return previousPage?.nextCursor ?? '';
}

export function messagesThroughPage(
	pages: Map<string, MailMessagePageCacheEntry>,
	actorEmail: string,
	mailbox: string,
	filter: MailMessageListFilter,
	pageIndex: number
) {
	const messages: MailMessage[] = [];
	const seenKeys = new Set<string>();
	for (let index = 0; index <= pageIndex; index += 1) {
		const page = pages.get(mailMessagePageCacheKey(actorEmail, mailbox, filter, index));
		if (!page) continue;
		for (const message of page.messages) {
			const key = mailMessageKey(message);
			if (seenKeys.has(key)) continue;
			seenKeys.add(key);
			messages.push(message);
		}
	}
	return messages;
}

export function removeMessageFromPageCache(pages: Map<string, MailMessagePageCacheEntry>, messageKey: string) {
	for (const [cacheKey, page] of pages) {
		const messages = page.messages.filter((message) => mailMessageKey(message) !== messageKey);
		if (messages.length === page.messages.length) continue;
		pages.set(cacheKey, { ...page, messages });
	}
}

export function updateMessageInPageCache(pages: Map<string, MailMessagePageCacheEntry>, messageKey: string, updateMessage: (message: MailMessage) => MailMessage) {
	for (const [cacheKey, page] of pages) {
		const messages = page.messages.map((message) => (mailMessageKey(message) === messageKey ? updateMessage(message) : message));
		pages.set(cacheKey, { ...page, messages });
	}
}
