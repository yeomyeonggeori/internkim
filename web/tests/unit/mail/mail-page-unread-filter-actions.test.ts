import { beforeEach, describe, expect, test } from 'bun:test';

import { mailText } from '../../../src/routes/mail/text';
import {
	createController,
	createDeferred,
	fetchMailMessagesCallCount,
	fetchMailMessagesQueries,
	inboxMessage,
	mailMessageListResponses,
	messagePageCacheKey,
	resetMailPageMessageActionTestState,
	selectMailPageMessage,
	setMailPageUnreadOnly,
	type MailMessageListResult
} from './mail-page-message-actions-test-helpers';

const readToday = { ...inboxMessage, uid: 400, subject: 'Read today', isRead: true };
const unreadFromSeptember = { ...inboxMessage, uid: 120, subject: 'Unread from September', isRead: false };
const unreadFromFebruary = { ...inboxMessage, uid: 30, subject: 'Unread from February', isRead: false };

function lastListQuery() {
	return fetchMailMessagesQueries.at(-1);
}

describe('the unread view of a mailbox', () => {
	beforeEach(resetMailPageMessageActionTestState);

	test('asks the server for unread mail rather than filtering the page already loaded', async () => {
		const controller = createController({ messages: [readToday], selectedMessage: readToday });
		mailMessageListResponses.push(Promise.resolve({ messages: [unreadFromSeptember], nextCursor: '' }));

		await setMailPageUnreadOnly(controller, mailText.ko, true);

		expect(lastListQuery()?.get('unreadOnly')).toBe('true');
		expect(lastListQuery()?.get('cursor')).toBeNull();
		expect(controller.messages).toEqual([unreadFromSeptember]);
		expect(controller.isShowingUnreadOnly).toBe(true);
	});

	test('continues to the next page of unread mail with the cursor the server gave', async () => {
		const controller = createController();
		mailMessageListResponses.push(
			Promise.resolve({ messages: [unreadFromSeptember], nextCursor: 'unread-cursor' }),
			Promise.resolve({ messages: [unreadFromFebruary], nextCursor: '' })
		);

		await setMailPageUnreadOnly(controller, mailText.ko, true);
		await controller.loadMoreMessages();

		expect(lastListQuery()?.get('unreadOnly')).toBe('true');
		expect(lastListQuery()?.get('cursor')).toBe('unread-cursor');
		expect(controller.messages).toEqual([unreadFromSeptember, unreadFromFebruary]);
		expect(controller.hasMoreMessages).toBe(false);
	});

	test('does not mark the message it selects on its own as read', async () => {
		const controller = createController();
		mailMessageListResponses.push(Promise.resolve({ messages: [unreadFromSeptember], nextCursor: '' }));

		await setMailPageUnreadOnly(controller, mailText.ko, true);

		expect(controller.selectedMessage?.uid).toBe(unreadFromSeptember.uid);
		expect(controller.messages[0].isRead).toBe(false);
	});

	test('keeps a message the person opens, now read, until they leave the view', async () => {
		const controller = createController();
		mailMessageListResponses.push(Promise.resolve({ messages: [unreadFromSeptember, unreadFromFebruary], nextCursor: '' }));
		await setMailPageUnreadOnly(controller, mailText.ko, true);

		selectMailPageMessage(controller, mailText.ko, unreadFromFebruary);
		await Promise.resolve();

		expect(controller.messages).toEqual([unreadFromSeptember, { ...unreadFromFebruary, isRead: true }]);
	});

	test('shows the remembered mailbox at once on leaving, and checks it with the server again', async () => {
		const controller = createController({
			messageListCache: new Map([
				[
					messagePageCacheKey('member@example.com', 'INBOX', '', 0),
					{
						actorEmail: 'member@example.com',
						mailbox: 'INBOX',
						searchText: '',
						isUnreadOnly: false,
						pageIndex: 0,
						cursor: '',
						messages: [readToday],
						nextCursor: '',
						fetchedAt: Date.now()
					}
				]
			])
		});
		mailMessageListResponses.push(Promise.resolve({ messages: [unreadFromSeptember], nextCursor: '' }));
		await setMailPageUnreadOnly(controller, mailText.ko, true);
		const refreshedMailbox = createDeferred<MailMessageListResult>();
		mailMessageListResponses.push(refreshedMailbox.promise);

		const leaving = setMailPageUnreadOnly(controller, mailText.ko, false);

		expect(controller.messages).toEqual([readToday]);
		expect(controller.isShowingUnreadOnly).toBe(false);
		refreshedMailbox.resolve({ messages: [readToday], nextCursor: '' });
		await leaving;
		expect(fetchMailMessagesCallCount).toBe(2);
		expect(lastListQuery()?.get('unreadOnly')).toBeNull();
	});

	test('ignores an unread page that arrives after the person left the view', async () => {
		const controller = createController({ messages: [readToday] });
		const lateUnreadPage = createDeferred<MailMessageListResult>();
		mailMessageListResponses.push(lateUnreadPage.promise, Promise.resolve({ messages: [readToday], nextCursor: '' }));

		const entering = setMailPageUnreadOnly(controller, mailText.ko, true);
		await setMailPageUnreadOnly(controller, mailText.ko, false);
		lateUnreadPage.resolve({ messages: [unreadFromSeptember], nextCursor: '' });
		await entering;

		expect(controller.messages).toEqual([readToday]);
		expect(controller.isShowingUnreadOnly).toBe(false);
	});
});
