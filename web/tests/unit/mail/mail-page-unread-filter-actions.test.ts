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
	refreshShownMessages,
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
		expect(controller.messages.map((message) => message.uid)).toEqual([unreadFromSeptember.uid]);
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
		expect(controller.messages.map((message) => message.uid)).toEqual([unreadFromSeptember.uid, unreadFromFebruary.uid]);
		expect(controller.hasMoreMessages).toBe(false);
	});

	test('marks the message it shows on its own as read and keeps it listed', async () => {
		const controller = createController();
		mailMessageListResponses.push(Promise.resolve({ messages: [unreadFromSeptember, unreadFromFebruary], nextCursor: '' }));

		await setMailPageUnreadOnly(controller, mailText.ko, true);

		expect(controller.selectedMessage?.uid).toBe(unreadFromSeptember.uid);
		expect(controller.selectedMessage?.isRead).toBe(true);
		expect(controller.messages).toEqual([{ ...unreadFromSeptember, isRead: true }, unreadFromFebruary]);
	});

	test('keeps a message the person opens, now read, until they leave the view', async () => {
		const controller = createController();
		mailMessageListResponses.push(Promise.resolve({ messages: [unreadFromSeptember, unreadFromFebruary], nextCursor: '' }));
		await setMailPageUnreadOnly(controller, mailText.ko, true);

		selectMailPageMessage(controller, mailText.ko, unreadFromFebruary);
		await Promise.resolve();

		expect(controller.messages).toEqual([
			{ ...unreadFromSeptember, isRead: true },
			{ ...unreadFromFebruary, isRead: true }
		]);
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

	test('does not show a message read elsewhere when the person comes into the view', () => {
		const readInInbox = { ...unreadFromSeptember, isRead: true };
		const controller = createController({
			canSelectFirstMessage: false,
			messageListCache: new Map([[messagePageCacheKey('member@example.com', 'INBOX', '', 0, 'unread'), unreadPage([readInInbox, unreadFromFebruary])]])
		});
		mailMessageListResponses.push(Promise.resolve({ messages: [unreadFromFebruary], nextCursor: '' }));

		void setMailPageUnreadOnly(controller, mailText.ko, true);

		expect(controller.visibleMessages().map((message) => message.uid)).toEqual([unreadFromFebruary.uid]);
	});

	test('keeps a message read in the view when the server stops listing it', async () => {
		const controller = createController();
		mailMessageListResponses.push(
			Promise.resolve({ messages: [unreadFromSeptember, unreadFromFebruary], nextCursor: '' }),
			Promise.resolve({ messages: [unreadFromFebruary], nextCursor: '' })
		);
		await setMailPageUnreadOnly(controller, mailText.ko, true);

		await refreshShownMessages(controller, mailText.ko);

		expect(controller.visibleMessages()).toEqual([{ ...unreadFromSeptember, isRead: true }, unreadFromFebruary]);
	});

	test('forgets what was read in the view once the person leaves it', async () => {
		const controller = createController();
		mailMessageListResponses.push(
			Promise.resolve({ messages: [unreadFromSeptember, unreadFromFebruary], nextCursor: '' }),
			Promise.resolve({ messages: [readToday], nextCursor: '' }),
			Promise.resolve({ messages: [unreadFromFebruary], nextCursor: '' })
		);
		await setMailPageUnreadOnly(controller, mailText.ko, true);
		await setMailPageUnreadOnly(controller, mailText.ko, false);
		controller.canSelectFirstMessage = false;

		const returning = setMailPageUnreadOnly(controller, mailText.ko, true);
		expect(controller.visibleMessages().map((message) => message.uid)).toEqual([unreadFromFebruary.uid]);
		await returning;
		expect(controller.visibleMessages().map((message) => message.uid)).toEqual([unreadFromFebruary.uid]);
	});
});

function unreadPage(messages: (typeof inboxMessage)[]) {
	return {
		actorEmail: 'member@example.com',
		mailbox: 'INBOX',
		searchText: '',
		isUnreadOnly: true,
		pageIndex: 0,
		cursor: '',
		messages,
		nextCursor: '',
		fetchedAt: Date.now()
	};
}
