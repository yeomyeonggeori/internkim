import { beforeEach, describe, expect, test } from 'bun:test';

import { mailText } from '../../../src/routes/mail/text';
import type { Mailbox } from '../../../src/routes/mail/mail-types';
import {
	archiveMessage,
	createController,
	createDeferred,
	type MailMessageListResult,
	fetchMailboxesCallCount,
	fetchMailMessagesCallCount,
	inboxMessage,
	loadMessagesPage,
	loadPageMailboxes,
	mailboxListResponses,
	mailMessageListResponses,
	moveMailMessageCallCount,
	moveMessageResponses,
	moveSelectedMailMessage,
	markMailMessageRead,
	resetMailPageMessageActionTestState,
	selectMailPageMessage,
	updateMailMessageFlagsCallCount,
	updateMessageFlagResponses
} from './mail-page-message-actions-test-helpers';

describe('mail page message mutation actions', () => {
	beforeEach(resetMailPageMessageActionTestState);

	test('marks an unread message read when it is opened, then recounts the mailboxes once', async () => {
		const unreadMessage = { ...inboxMessage, isRead: false };
		const controller = createController({ messages: [unreadMessage] });
		mailboxListResponses.push(Promise.resolve([{ name: 'INBOX', displayName: 'INBOX', unseen: 0, total: 3 }]));

		selectMailPageMessage(controller, mailText.ko, unreadMessage);
		await settle();

		expect(updateMailMessageFlagsCallCount).toBe(1);
		expect(fetchMailboxesCallCount).toBe(1);
		expect(controller.messages).toEqual([{ ...unreadMessage, isRead: true }]);
		expect(controller.mailboxes).toEqual([{ name: 'INBOX', displayName: 'INBOX', unseen: 0, total: 3 }]);
	});

	test('does not re-mark a message that is already read', async () => {
		const readMessage = { ...inboxMessage, isRead: true };
		const controller = createController({ messages: [readMessage] });

		selectMailPageMessage(controller, mailText.ko, readMessage);
		await Promise.resolve();

		expect(updateMailMessageFlagsCallCount).toBe(0);
	});

	test('removes moved messages locally and refreshes mailbox counts', async () => {
		const controller = createController({
			messages: [inboxMessage, archiveMessage],
			selectedMessage: inboxMessage,
			mailboxes: [{ name: 'Archive', displayName: 'Archive', unseen: 0, total: 0 }],
			pageMailboxes: () => [{ name: 'Archive', displayName: 'Archive', unseen: 0, total: 0 }]
		});
		moveMessageResponses.push(Promise.resolve());
		mailboxListResponses.push(Promise.resolve([{ name: 'Archive', displayName: 'Archive', unseen: 1, total: 2 }]));

		await moveSelectedMailMessage(controller, mailText.ko, 'archive');

		expect(moveMailMessageCallCount).toBe(1);
		expect(fetchMailMessagesCallCount).toBe(0);
		expect(fetchMailboxesCallCount).toBe(1);
		expect(controller.messages).toEqual([archiveMessage]);
		expect(controller.selectedMessage).toEqual(archiveMessage);
		expect(controller.mailboxes).toEqual([{ name: 'Archive', displayName: 'Archive', unseen: 1, total: 2 }]);
	});

	test('removes the moved message when selection changes while moving it', async () => {
		const controller = createController({
			messages: [inboxMessage, archiveMessage],
			selectedMessage: inboxMessage,
			mailboxes: [{ name: 'Archive', displayName: 'Archive', unseen: 0, total: 0 }],
			pageMailboxes: () => [{ name: 'Archive', displayName: 'Archive', unseen: 0, total: 0 }]
		});
		const moveResponse = createDeferred<void>();
		moveMessageResponses.push(moveResponse.promise);

		const moveMessage = moveSelectedMailMessage(controller, mailText.ko, 'archive');
		controller.selectedMessage = archiveMessage;
		moveResponse.resolve();
		await moveMessage;

		expect(controller.messages).toEqual([archiveMessage]);
		expect(controller.selectedMessage).toEqual(archiveMessage);
	});

	test('clears previous errors after moving a message succeeds', async () => {
		const controller = createController({
			errorMessage: 'previous failure',
			messages: [inboxMessage],
			selectedMessage: inboxMessage,
			mailboxes: [{ name: 'Archive', displayName: 'Archive', unseen: 0, total: 0 }],
			pageMailboxes: () => [{ name: 'Archive', displayName: 'Archive', unseen: 0, total: 0 }]
		});
		moveMessageResponses.push(Promise.resolve());

		await moveSelectedMailMessage(controller, mailText.ko, 'archive');

		expect(controller.errorMessage).toBe('');
	});

	test('optimistically moves message and updates mailbox counts, rolling back on failure', async () => {
		const mailboxes = [
			{ name: 'INBOX', displayName: 'INBOX', unseen: 2, total: 5 },
			{ name: 'Archive', displayName: 'Archive', unseen: 0, total: 1 }
		];
		const controller = createController({
			messages: [inboxMessage, archiveMessage],
			selectedMessage: inboxMessage,
			mailboxes,
			pageMailboxes: () => controller.mailboxes
		});
		const moveResponse = createDeferred<void>();
		moveMessageResponses.push(moveResponse.promise);
		mailboxListResponses.push(Promise.resolve(mailboxes));

		const pending = moveSelectedMailMessage(controller, mailText.ko, 'archive');
		expect(controller.messages).toEqual([archiveMessage]);
		expect(controller.selectedMessage).toEqual(archiveMessage);
		expect(controller.mailboxes).toEqual([
			{ name: 'INBOX', displayName: 'INBOX', unseen: 1, total: 4 },
			{ name: 'Archive', displayName: 'Archive', unseen: 1, total: 2 }
		]);

		moveResponse.reject(new Error('network down'));
		await pending;
		await settle();

		expect(controller.messages).toEqual([inboxMessage, archiveMessage]);
		expect(controller.selectedMessage).toEqual(inboxMessage);
		expect(controller.mailboxes).toEqual(mailboxes);
		expect(controller.errorMessage).toBe(mailText.ko.errors.moveMessage);
	});

	test('optimistically marks message read and decrements unseen count, rolling back on failure', async () => {
		const unreadMessage = { ...inboxMessage, isRead: false };
		const mailboxes = [{ name: 'INBOX', displayName: 'INBOX', unseen: 3, total: 5 }];
		const controller = createController({
			messages: [unreadMessage],
			selectedMessage: unreadMessage,
			mailboxes
		});
		const flagResponse = createDeferred<void>();
		updateMessageFlagResponses.push(flagResponse.promise);
		mailboxListResponses.push(Promise.resolve(mailboxes));

		const pending = markMailMessageRead(controller, mailText.ko, unreadMessage);
		expect(controller.messages[0].isRead).toBe(true);
		expect(controller.selectedMessage?.isRead).toBe(true);
		expect(controller.mailboxes[0].unseen).toBe(2);

		flagResponse.reject(new Error('flag failed'));
		await pending;
		await settle();

		expect(controller.messages[0].isRead).toBe(false);
		expect(controller.selectedMessage?.isRead).toBe(false);
		expect(controller.mailboxes[0].unseen).toBe(3);
		expect(controller.errorMessage).toBe(mailText.ko.errors.updateMessageFlags);
	});

	test('rolls back only the failed move when overlapping moves settle out of order', async () => {
		const messageA = { ...inboxMessage, uid: 1, subject: 'First', isRead: false };
		const messageB = { ...inboxMessage, uid: 2, subject: 'Second', isRead: false };
		const messageC = { ...inboxMessage, uid: 3, subject: 'Third', isRead: true };
		const cacheKey = 'member@example.com\u0000INBOX\u0000\u0000all\u00000';
		const mailboxes = [
			{ name: 'INBOX', displayName: 'INBOX', unseen: 2, total: 3 },
			{ name: 'Archive', displayName: 'Archive', unseen: 0, total: 0 }
		];
		const controller = createController({
			messages: [messageA, messageB, messageC],
			selectedMessage: messageA,
			mailboxes,
			pageMailboxes: () => controller.mailboxes,
			messageListCache: new Map([
				[
					cacheKey,
					{
						actorEmail: 'member@example.com',
						mailbox: 'INBOX',
						searchText: '',
						isUnreadOnly: false,
						pageIndex: 0,
						cursor: '',
						messages: [messageA, messageB, messageC],
						nextCursor: '',
						fetchedAt: Date.now()
					}
				]
			])
		});

		const moveA = createDeferred<void>();
		const moveB = createDeferred<void>();
		moveMessageResponses.push(moveA.promise, moveB.promise);
		// Delay mailbox refresh after moveB so moveA fails before mailbox refresh overwrites counts.
		const refreshMailboxes = createDeferred<typeof mailboxes>();
		mailboxListResponses.push(refreshMailboxes.promise);

		const pendingA = moveSelectedMailMessage(controller, mailText.ko, 'archive');
		expect(controller.messages).toEqual([messageB, messageC]);
		expect(controller.selectedMessage).toEqual(messageB);

		const pendingB = moveSelectedMailMessage(controller, mailText.ko, 'archive');
		expect(controller.messages).toEqual([messageC]);
		expect(controller.mailboxes).toEqual([
			{ name: 'INBOX', displayName: 'INBOX', unseen: 0, total: 1 },
			{ name: 'Archive', displayName: 'Archive', unseen: 2, total: 2 }
		]);

		// Second move succeeds; first move fails.
		moveB.resolve();
		await Promise.resolve();
		moveA.reject(new Error('move A failed'));
		await pendingA;

		// Only messageA is restored; messageB stays moved!
		expect(controller.messages).toEqual([messageA, messageC]);
		expect(controller.messageListCache.get(cacheKey)?.messages).toEqual([messageA, messageC]);
		expect(controller.mailboxes).toEqual([
			{ name: 'INBOX', displayName: 'INBOX', unseen: 1, total: 2 },
			{ name: 'Archive', displayName: 'Archive', unseen: 1, total: 1 }
		]);
		expect(controller.errorMessage).toBe(mailText.ko.errors.moveMessage);

		refreshMailboxes.resolve([
			{ name: 'INBOX', displayName: 'INBOX', unseen: 1, total: 2 },
			{ name: 'Archive', displayName: 'Archive', unseen: 1, total: 1 }
		]);
		await pendingB;
	});

	test('rolls back only the failed flag toggle when overlapping flag updates settle out of order', async () => {
		const unreadA = { ...inboxMessage, uid: 10, isRead: false };
		const unreadB = { ...inboxMessage, uid: 11, isRead: false };
		const mailboxes = [{ name: 'INBOX', displayName: 'INBOX', unseen: 2, total: 2 }];
		const controller = createController({
			messages: [unreadA, unreadB],
			selectedMessage: unreadA,
			mailboxes
		});
		const flagA = createDeferred<void>();
		const flagB = createDeferred<void>();
		const refreshMailboxes = createDeferred<typeof mailboxes>();
		updateMessageFlagResponses.push(flagA.promise, flagB.promise);
		mailboxListResponses.push(refreshMailboxes.promise);

		const pendingA = markMailMessageRead(controller, mailText.ko, unreadA);
		const pendingB = markMailMessageRead(controller, mailText.ko, unreadB);
		expect(controller.mailboxes[0].unseen).toBe(0);

		flagB.resolve();
		await Promise.resolve();
		flagA.reject(new Error('flag A failed'));
		await pendingA;

		expect(controller.messages.find((m) => m.uid === 10)?.isRead).toBe(false);
		expect(controller.messages.find((m) => m.uid === 11)?.isRead).toBe(true);
		expect(controller.mailboxes[0].unseen).toBe(1);

		refreshMailboxes.resolve([{ name: 'INBOX', displayName: 'INBOX', unseen: 1, total: 2 }]);
		await pendingB;
	});

	test('keeps a message marked read when an earlier message list fetch resolves with stale isRead=false', async () => {
		const unread = { ...inboxMessage, uid: 20, isRead: false };
		const controller = createController({ messages: [unread], mailboxes: [{ name: 'INBOX', displayName: 'INBOX', unseen: 1, total: 1 }] });
		const staleList = createDeferred<{ messages: typeof controller.messages; nextCursor: string }>();
		const flagWrite = createDeferred<void>();
		mailMessageListResponses.push(staleList.promise);
		updateMessageFlagResponses.push(flagWrite.promise);

		const loading = loadMessagesPage(controller, mailText.ko, false);
		const marking = markMailMessageRead(controller, mailText.ko, unread);
		expect(controller.messages[0].isRead).toBe(true);

		staleList.resolve({ messages: [{ ...unread, isRead: false }], nextCursor: '' });
		await loading;
		expect(controller.messages[0].isRead).toBe(true);

		flagWrite.resolve();
		await marking;
		expect(controller.messages[0].isRead).toBe(true);
	});

	test('recounts every mailbox the message may also live in once the change settles', async () => {
		const unread = { ...inboxMessage, uid: 30, isRead: false };
		const controller = createController({
			messages: [unread],
			mailboxes: [
				{ name: 'INBOX', displayName: 'INBOX', unseen: 41, total: 50 },
				{ name: '[Gmail]/전체보관함', displayName: '[Gmail]/전체보관함', unseen: 41, total: 100 }
			]
		});
		updateMessageFlagResponses.push(Promise.resolve());
		mailboxListResponses.push(
			Promise.resolve([
				{ name: 'INBOX', displayName: 'INBOX', unseen: 40, total: 50 },
				{ name: '[Gmail]/전체보관함', displayName: '[Gmail]/전체보관함', unseen: 40, total: 100 }
			])
		);

		await markMailMessageRead(controller, mailText.ko, unread);
		await settle();

		expect(fetchMailboxesCallCount).toBe(1);
		expect(controller.mailboxes[0].unseen).toBe(40);
		expect(controller.mailboxes[1].unseen).toBe(40);
	});

	test('recounts once after several reads in a row, without the count jumping back between them', async () => {
		const first = { ...inboxMessage, uid: 30, isRead: false };
		const second = { ...inboxMessage, uid: 31, isRead: false };
		const controller = createController({ messages: [second, first], mailboxes: [{ name: 'INBOX', displayName: 'INBOX', unseen: 37, total: 379 }] });
		const firstFlag = createDeferred<void>();
		const secondFlag = createDeferred<void>();
		updateMessageFlagResponses.push(firstFlag.promise, secondFlag.promise);
		mailboxListResponses.push(Promise.resolve([{ name: 'INBOX', displayName: 'INBOX', unseen: 35, total: 379 }]));

		const readingFirst = markMailMessageRead(controller, mailText.ko, first);
		const readingSecond = markMailMessageRead(controller, mailText.ko, second);
		expect(controller.mailboxes[0].unseen).toBe(35);
		firstFlag.resolve();
		await readingFirst;
		await settle();
		expect(fetchMailboxesCallCount).toBe(0);
		expect(controller.mailboxes[0].unseen).toBe(35);

		secondFlag.resolve();
		await readingSecond;
		await settle();
		expect(fetchMailboxesCallCount).toBe(1);
		expect(controller.mailboxes[0].unseen).toBe(35);
	});

	test('ignores mailbox counts the server read before a message was marked read', async () => {
		const unread = { ...inboxMessage, isRead: false };
		const controller = createController({ messages: [unread], mailboxes: [{ name: 'INBOX', displayName: 'INBOX', unseen: 37, total: 379 }] });
		const countsReadEarlier = createDeferred<Mailbox[]>();
		const flag = createDeferred<void>();
		mailboxListResponses.push(countsReadEarlier.promise, Promise.resolve([{ name: 'INBOX', displayName: 'INBOX', unseen: 36, total: 379 }]));
		updateMessageFlagResponses.push(flag.promise);

		const loadingCounts = loadPageMailboxes(controller, mailText.ko);
		const reading = markMailMessageRead(controller, mailText.ko, unread);
		countsReadEarlier.resolve([{ name: 'INBOX', displayName: 'INBOX', unseen: 37, total: 379 }]);
		await loadingCounts;
		expect(controller.mailboxes[0].unseen).toBe(36);

		flag.resolve();
		await reading;
		await settle();
		expect(fetchMailboxesCallCount).toBe(2);
		expect(controller.mailboxes[0].unseen).toBe(36);
	});

	test('a page asked before a message was marked read still shows it read when it answers after the mark', async () => {
		const unread = { ...inboxMessage, isRead: false };
		const controller = createController({ messages: [unread], canSelectFirstMessage: false });
		const pageAskedEarlier = createDeferred<MailMessageListResult>();
		mailMessageListResponses.push(pageAskedEarlier.promise);

		const loading = loadMessagesPage(controller, mailText.ko);
		await markMailMessageRead(controller, mailText.ko, unread);
		pageAskedEarlier.resolve({ messages: [unread], nextCursor: '' });
		await loading;

		expect(controller.messages).toEqual([{ ...unread, isRead: true }]);
		expect([...controller.messageListCache.values()].flatMap((page) => page.messages)).toEqual([{ ...unread, isRead: true }]);
	});

	test('a page asked before a message was moved does not bring it back', async () => {
		const laterInboxMessage = { ...inboxMessage, uid: 2, subject: 'Later' };
		const controller = createController({
			messages: [inboxMessage, laterInboxMessage],
			selectedMessage: inboxMessage,
			canSelectFirstMessage: false,
			mailboxes: [{ name: 'Archive', displayName: 'Archive', unseen: 0, total: 0 }],
			pageMailboxes: () => [{ name: 'Archive', displayName: 'Archive', unseen: 0, total: 0 }]
		});
		const pageAskedEarlier = createDeferred<MailMessageListResult>();
		mailMessageListResponses.push(pageAskedEarlier.promise);

		const loading = loadMessagesPage(controller, mailText.ko);
		await moveSelectedMailMessage(controller, mailText.ko, 'archive');
		pageAskedEarlier.resolve({ messages: [inboxMessage, laterInboxMessage], nextCursor: '' });
		await loading;

		expect(moveMailMessageCallCount).toBe(1);
		expect(controller.messages.map((message) => message.uid)).toEqual([laterInboxMessage.uid]);
	});
});

function settle() {
	return new Promise((resolve) => setTimeout(resolve, 0));
}
