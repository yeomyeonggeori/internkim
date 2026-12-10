import { beforeEach, describe, expect, test } from 'bun:test';

import { mailText } from '../../../src/routes/mail/text';
import type { MailMessage } from '../../../src/routes/mail/mail-types';
import {
	createController,
	createDeferred,
	inboxMessage,
	mailMessageListResponses,
	messagePageCacheKey,
	refreshShownMessages,
	resetMailPageMessageActionTestState,
	updateMailMessageFlagsCallCount,
	type MailMessageListResult
} from './mail-page-message-actions-test-helpers';

function message(uid: number, isRead = true): MailMessage {
	return { ...inboxMessage, uid, subject: `Message ${uid}`, isRead };
}

function inboxPage(pageIndex: number, messages: MailMessage[], nextCursor: string, cursor = '') {
	return [
		messagePageCacheKey('member@example.com', 'INBOX', '', pageIndex),
		{
			actorEmail: 'member@example.com',
			mailbox: 'INBOX',
			searchText: '',
			isUnreadOnly: false,
			pageIndex,
			cursor,
			messages,
			nextCursor,
			fetchedAt: Date.now()
		}
	] as const;
}

describe('refreshing the open mailbox in the background', () => {
	beforeEach(resetMailPageMessageActionTestState);

	test('shows new mail at the top without moving the selection or marking anything read', async () => {
		const opened = message(5);
		const arrived = message(6, false);
		const controller = createController({
			messages: [opened],
			selectedMessage: opened,
			messageListCache: new Map([inboxPage(0, [opened], '')])
		});
		mailMessageListResponses.push(Promise.resolve({ messages: [arrived, opened], nextCursor: '' }));

		await refreshShownMessages(controller, mailText.ko);

		expect(controller.messages).toEqual([arrived, opened]);
		expect(controller.selectedMessage).toEqual(opened);
		expect(updateMailMessageFlagsCallCount).toBe(0);
	});

	test('keeps older pages reachable when new mail pushes the first page down', async () => {
		const controller = createController({
			messagePageIndex: 1,
			messages: [message(5), message(4), message(3), message(2)],
			messageListCache: new Map([inboxPage(0, [message(5), message(4)], 'older-than-4'), inboxPage(1, [message(3), message(2)], '', 'older-than-4')])
		});
		mailMessageListResponses.push(Promise.resolve({ messages: [message(6, false), message(5)], nextCursor: 'older-than-5' }));

		await refreshShownMessages(controller, mailText.ko);

		expect(controller.messages.map((candidate) => candidate.uid)).toEqual([6, 5, 4, 3, 2]);
		expect(controller.messageListCache.get(messagePageCacheKey('member@example.com', 'INBOX', '', 0))?.nextCursor).toBe('older-than-4');
	});

	test('leaves the list alone when the person started another load meanwhile', async () => {
		const shown = message(5);
		const controller = createController({ messages: [shown], messageListCache: new Map([inboxPage(0, [shown], '')]) });
		const response = createDeferred<MailMessageListResult>();
		mailMessageListResponses.push(response.promise);

		const refreshing = refreshShownMessages(controller, mailText.ko);
		controller.messageListRequestID += 1;
		response.resolve({ messages: [message(6, false), shown], nextCursor: '' });
		await refreshing;

		expect(controller.messages).toEqual([shown]);
	});
});
