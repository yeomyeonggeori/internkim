import { beforeEach, describe, expect, test } from 'bun:test';

import { mailText } from '../../../src/routes/mail/text';
import {
	archiveMessage,
	createController,
	createDeferred,
	fetchMailMessageCallCount,
	inboxMessage,
	loadMessageDetail,
	mailMessageDetailResponses,
	prefetchMessageDetail,
	resetMailPageMessageActionTestState,
	selectMailPageMessage
} from './mail-page-message-actions-test-helpers';
import type { MailMessage } from '../../../src/routes/mail/mail-types';

describe('mail page message detail actions', () => {
	beforeEach(resetMailPageMessageActionTestState);

	test('preserves optimistic isRead=true when BODY.PEEK detail resolves with isRead=false', async () => {
		const unread = { ...inboxMessage, isRead: false };
		const controller = createController({ messages: [unread] });
		const detailResponse = createDeferred<Partial<MailMessage>>();
		mailMessageDetailResponses.push(detailResponse.promise);

		selectMailPageMessage(controller, mailText.ko, unread);
		expect(controller.messages[0].isRead).toBe(true);
		expect(controller.selectedMessage?.isRead).toBe(true);

		detailResponse.resolve({ ...unread, body: 'Full body', isRead: false });
		await Promise.resolve();
		await Promise.resolve();

		expect(controller.messages[0].isRead).toBe(true);
		expect(controller.selectedMessage?.isRead).toBe(true);
		expect(controller.selectedMessage?.body).toBe('Full body');
		expect(controller.messageDetailCache.get('INBOX:1')?.isRead).toBe(true);
	});

	test('ignores stale message details after selected message changes', async () => {
		const controller = createController({ messages: [inboxMessage, archiveMessage], selectedMessage: inboxMessage });
		const firstResponse = createDeferred<Partial<MailMessage>>();
		const secondResponse = createDeferred<Partial<MailMessage>>();
		mailMessageDetailResponses.push(firstResponse.promise, secondResponse.promise);

		const firstLoad = loadMessageDetail(controller, mailText.ko, inboxMessage);
		controller.selectedMessage = archiveMessage;
		const secondLoad = loadMessageDetail(controller, mailText.ko, archiveMessage);
		secondResponse.resolve({ body: 'Archive detail' });
		await secondLoad;

		firstResponse.resolve({ body: 'Inbox detail' });
		await firstLoad;

		expect(controller.selectedMessage).toEqual({ ...archiveMessage, body: 'Archive detail' });
		expect(controller.isLoadingMessage).toBe(false);
	});

	test('reads a selected message once when the list prefetches it while its body is still loading', async () => {
		const controller = createController({ messages: [inboxMessage] });
		const detailResponse = createDeferred<Partial<MailMessage>>();
		mailMessageDetailResponses.push(detailResponse.promise);

		const loading = loadMessageDetail(controller, mailText.ko, inboxMessage);
		controller.selectedMessage = inboxMessage;
		prefetchMessageDetail(controller, mailText.ko, inboxMessage);
		detailResponse.resolve({ body: 'Inbox detail' });
		await loading;

		expect(fetchMailMessageCallCount).toBe(1);
		expect(controller.selectedMessage?.body).toBe('Inbox detail');
		expect(controller.isLoadingMessage).toBe(false);
	});

	test('reads a message once when it is selected while its prefetch is in flight', async () => {
		const controller = createController({ messages: [inboxMessage] });
		const detailResponse = createDeferred<Partial<MailMessage>>();
		mailMessageDetailResponses.push(detailResponse.promise);

		prefetchMessageDetail(controller, mailText.ko, inboxMessage);
		selectMailPageMessage(controller, mailText.ko, inboxMessage);
		detailResponse.resolve({ body: 'Inbox detail' });
		await detailResponse.promise;
		await Promise.resolve();
		await Promise.resolve();

		expect(fetchMailMessageCallCount).toBe(1);
		expect(controller.selectedMessage?.body).toBe('Inbox detail');
	});

	test('reuses loaded message detail when selecting the same message again', async () => {
		const controller = createController({ messages: [inboxMessage], selectedMessage: inboxMessage });
		mailMessageDetailResponses.push(Promise.resolve({ body: 'Inbox detail' }));

		await loadMessageDetail(controller, mailText.ko, inboxMessage);
		await loadMessageDetail(controller, mailText.ko, { ...inboxMessage, body: 'Inbox detail' });

		expect(fetchMailMessageCallCount).toBe(1);
		expect(controller.selectedMessage).toEqual({ ...inboxMessage, body: 'Inbox detail' });
	});
});
