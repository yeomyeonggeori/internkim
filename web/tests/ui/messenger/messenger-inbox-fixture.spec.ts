import { expect, test, type Locator, type Page } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from '../shell/workspace-loading-fixture';
import { everyScreen } from '../support/screen-widths';
import { swipeSideways } from './swipe-sideways';

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

const postedAt = '2026-10-06T02:00:00.000Z';

const conversations = [
	{ id: 'channel-1', name: '광장', kind: 'group', isPrivate: false, participantExternalIDs: ['pk-park', 'pk-choi'] },
	{ id: 'dm-1', name: '박예시', kind: 'dm', isPrivate: true, participantExternalIDs: ['pk-park'] }
];

const people = [
	{ externalID: 'pk-park', name: '박예시' },
	{ externalID: 'pk-choi', name: '최견본' }
];

const members = [
	{ id: '30000000-0000-4000-8000-000000000002', name: '박예시', email: 'park@example.com', messenger: { buzz: 'pk-park' }, is_admin: false },
	{ id: '30000000-0000-4000-8000-000000000003', name: '최견본', email: 'choi@example.com', messenger: { buzz: 'pk-choi' }, is_admin: false }
];

const messages = {
	'channel-1': [
		{ id: 'root-1', conversationID: 'channel-1', authorExternalID: 'pk-park', body: '배포 일정 공유드려요', postedAt: '2026-10-06T01:00:00.000Z', reactions: [], attachments: [] },
		{ id: 'reply-1', conversationID: 'channel-1', parentID: 'root-1', authorExternalID: 'pk-park', body: '로그인 화면 고쳤어요', postedAt, reactions: [], attachments: [] },
		{ id: 'mention-1', conversationID: 'channel-1', authorExternalID: 'pk-choi', body: '@이샘플 확인 부탁드려요', postedAt: '2026-10-06T01:30:00.000Z', reactions: [], attachments: [] }
	],
	'dm-1': [
		{ id: 'direct-1', conversationID: 'dm-1', authorExternalID: 'pk-park', body: '감사합니다', postedAt: '2026-10-05T01:00:00.000Z', reactions: [], attachments: [] }
	]
};

const inbox = [
	{ reason: 'thread_reply', isUnread: true, message: { id: 'reply-1', conversationID: 'channel-1', parentID: 'root-1', authorExternalID: 'pk-park', body: '로그인 화면 고쳤어요', postedAt } },
	{ reason: 'mention', isUnread: true, message: { id: 'mention-1', conversationID: 'channel-1', authorExternalID: 'pk-choi', body: '@이샘플 확인 부탁드려요', postedAt: '2026-10-06T01:30:00.000Z' } },
	{ reason: 'direct', isUnread: false, message: { id: 'direct-1', conversationID: 'dm-1', authorExternalID: 'pk-park', body: '감사합니다', postedAt: '2026-10-05T01:00:00.000Z' } }
];

class MessengerInboxFixture extends WorkspaceLoadingFixture {
	readonly marks: Record<string, unknown>[] = [];

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.conversations.list') return { status: 200, body: { conversations } };
		if (capability === 'person.people.list') return { status: 200, body: { people } };
		if (capability === 'person.inbox.list') return { status: 200, body: { items: this.inboxAnswering(body) } };
		if (capability === 'person.messages.list') {
			const conversationID = String(body.conversationID);
			return { status: 200, body: { messages: conversationID === 'channel-1' ? messages['channel-1'] : messages['dm-1'], hasMoreBefore: false } };
		}
		if (capability === 'person.read_state.mark') {
			this.marks.push(body);
			return { status: 200, body: {} };
		}
		return super.host(capability, body);
	}

	private inboxAnswering(body: Record<string, unknown>) {
		const items = inbox.map((item) => (this.isMarkedRead(item.message.id) ? { ...item, isUnread: false } : item));
		return body.unreadOnly === true ? items.filter((item) => item.isUnread) : items;
	}

	private isMarkedRead(messageID: string): boolean {
		return this.marks.some((mark) => mark.messageID === messageID);
	}
}

class LongInboxFixture extends MessengerInboxFixture {
	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability !== 'person.inbox.list') return super.host(capability, body);
		const olderEntries = Array.from({ length: 40 }, (_, index) => ({
			reason: 'mention',
			isUnread: true,
			message: { id: `older-${index}`, conversationID: 'dm-1', authorExternalID: 'pk-park', body: `지난 메시지 ${index}`, postedAt: new Date(Date.parse('2026-10-04T01:00:00.000Z') - index * 60_000).toISOString() }
		}));
		return { status: 200, body: { items: [...inbox, ...olderEntries] } };
	}
}

class PagedInboxFixture extends MessengerInboxFixture {
	readonly pagesAsked: unknown[] = [];

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability !== 'person.inbox.list') return super.host(capability, body);
		if (!body.until) return { status: 200, body: { items: inbox, hasMoreBefore: true } };
		this.pagesAsked.push(body.until);
		const older = { reason: 'mention', isUnread: true, message: { id: 'channel-older-1', conversationID: 'channel-1', authorExternalID: 'pk-choi', body: '지난주 회의록이에요', postedAt: '2026-10-01T01:00:00.000Z' } };
		return { status: 200, body: { items: [older], hasMoreBefore: false } };
	}
}

class FailingOlderInboxFixture extends PagedInboxFixture {
	isOlderFailing = true;

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.inbox.list' && body.until && this.isOlderFailing) return { status: 502, body: { error: 'the relay is busy' } };
		return super.host(capability, body);
	}
}

class OlderUnreadInboxFixture extends MessengerInboxFixture {
	readonly unreadAsked: unknown[] = [];

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability !== 'person.inbox.list' || body.unreadOnly !== true) return super.host(capability, body);
		this.unreadAsked.push(body);
		const olderUnread = { reason: 'direct', isUnread: true, message: { id: 'direct-old-unread', conversationID: 'dm-1', authorExternalID: 'pk-park', body: '지난달에 보낸 자료예요', postedAt: '2026-09-01T01:00:00.000Z' } };
		return { status: 200, body: { items: [...inbox.filter((item) => item.isUnread), olderUnread], hasMoreBefore: false } };
	}
}

class FailingInboxFixture extends MessengerInboxFixture {
	isFailing = true;

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.inbox.list' && this.isFailing) return { status: 502, body: { error: 'the inbox is broken' } };
		return super.host(capability, body);
	}
}

class EmptyInboxFixture extends MessengerInboxFixture {
	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.inbox.list') return { status: 200, body: { items: [] } };
		return super.host(capability, body);
	}
}

class RememberedEmptyInboxFixture extends EmptyInboxFixture {
	isFailing = false;

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.inbox.list' && this.isFailing) return { status: 502, body: { error: 'the inbox is broken' } };
		return super.host(capability, body);
	}
}

async function openMessenger(page: Page, width: number, fixture = new MessengerInboxFixture(), path = '/messenger'): Promise<MessengerInboxFixture> {
	await page.setViewportSize({ width, height: 900 });
	await prepareWorkspaceLoading(page, fixture);
	await page.route('http://127.0.0.1:56801/rest/v1/member?**', async (route) => {
		if (route.request().url().includes('user_id=eq.')) return route.fallback();
		await route.fulfill({ json: members });
	});
	await page.goto(path);
	return fixture;
}

function conversationHeader(page: Page) {
	return page.locator('header', { has: page.getByRole('button', { name: '대화 검색' }) }).getByText('광장', { exact: true });
}

function inboxPanel(page: Page) {
	return page.getByRole('complementary', { name: '수신함' });
}

function fullScreenChannelList(page: Page) {
	return page.locator('[data-messenger-channel-list]');
}

async function openPhoneInbox(page: Page) {
	await expect(fullScreenChannelList(page)).toBeVisible();
	await fullScreenChannelList(page).getByRole('button', { name: '수신함', exact: true }).click();
	await expect(inboxPanel(page)).toBeVisible();
}

test('the inbox opens first on desktop with the newest item already shown instead of an empty picker', async ({ page }) => {
	const fixture = await openMessenger(page, 1280);

	const panel = inboxPanel(page);
	await expect(panel.locator('[data-inbox-entry]')).toHaveText([/박예시.*글타래\s*광장.*로그인 화면 고쳤어요/s, /최견본.*채널\s*광장/s, /박예시.*개인 메시지.*감사합니다/s]);
	const inboxButton = page.getByRole('button', { name: '수신함', exact: true });
	await expect(inboxButton).toHaveAttribute('data-active', 'true');
	await expect(page.getByText('항목을 고르세요')).toHaveCount(0);
	await expect(page.getByRole('button', { name: '글타래 광장', exact: true })).toBeVisible();
	await expect(page.getByRole('region', { name: '글타래' }).getByText('로그인 화면 고쳤어요')).toBeVisible();
	await expect.poll(() => fixture.marks).toContainEqual({ conversationID: 'channel-1', parentID: 'root-1', messageID: 'reply-1' });
	await expect(page.getByRole('listitem').filter({ has: inboxButton })).toContainText('1');

	await panel.getByRole('tab', { name: '읽지 않음' }).click();
	await expect(panel.locator('[data-inbox-entry]')).toHaveCount(1);
});

test('an item read from the unread view stays there without its dot until the view is opened again', async ({ page }) => {
	await openMessenger(page, 1280);
	const panel = inboxPanel(page);
	await expect(panel.locator('[data-inbox-entry]')).toHaveCount(3);

	await panel.getByRole('tab', { name: '읽지 않음' }).click();
	const mention = panel.locator('[data-inbox-entry="mention-1"]');
	await expect(mention.getByRole('img', { name: '읽지 않음' })).toBeVisible();

	await mention.getByRole('button', { name: '최견본' }).click();

	await expect(panel.locator('[data-inbox-entry]')).toHaveCount(1);
	await expect(mention.getByRole('img', { name: '읽지 않음' })).toHaveCount(0);

	await panel.getByRole('tab', { name: '전체' }).click();
	await panel.getByRole('tab', { name: '읽지 않음' }).click();
	await expect(panel.locator('[data-inbox-entry]')).toHaveCount(0);
	await expect(panel.getByText('읽지 않은 소식이 없어요')).toBeVisible();
});

test('an empty inbox cannot be selected and clicking it tells the reader with a toast', async ({ page }) => {
	await openMessenger(page, 1280, new EmptyInboxFixture());

	await expect(inboxPanel(page)).toBeHidden();
	await expect(conversationHeader(page)).toBeVisible();
	const inboxButton = page.getByRole('button', { name: '수신함', exact: true });
	await expect(inboxButton).toHaveAttribute('data-empty', 'true');
	await expect(inboxButton).not.toHaveAttribute('data-active', 'true');

	await inboxButton.click();

	await expect(inboxPanel(page)).toBeHidden();
	await expect(page.getByText('수신함이 비어 있습니다.')).toBeVisible();
});

test('an inbox remembered as empty opens the conversation but claims nothing until the inbox answers', async ({ page }) => {
	const fixture = new RememberedEmptyInboxFixture();
	await page.setViewportSize({ width: 1280, height: 900 });
	await prepareWorkspaceLoading(page, fixture);
	await page.route('http://127.0.0.1:56801/auth/v1/user', (route) =>
		route.fulfill({ json: { id: '10000000-0000-4000-8000-000000000001', email: 'member@example.com' } })
	);
	await page.route('http://127.0.0.1:56801/rest/v1/member?**', async (route) => {
		if (route.request().url().includes('user_id=eq.')) return route.fallback();
		await route.fulfill({ json: members });
	});
	await page.goto('/messenger');
	const inboxButton = page.getByRole('button', { name: '수신함', exact: true });
	await expect(inboxButton).toHaveAttribute('data-empty', 'true');

	fixture.hold('person.inbox.list');
	await page.goto('/messenger');
	await expect(conversationHeader(page)).toBeVisible();
	await expect(inboxPanel(page)).toBeHidden();

	await inboxButton.click();
	await expect(inboxPanel(page).getByRole('status')).toBeVisible();
	await expect(page.getByText('수신함이 비어 있습니다.')).toHaveCount(0);

	fixture.isFailing = true;
	fixture.release('person.inbox.list');
	await expect(inboxPanel(page).getByRole('alert')).toHaveText('수신함을 불러오지 못했습니다');
	await expect(page.getByText('수신함이 비어 있습니다.')).toHaveCount(0);
});

for (const width of everyScreen) {
	test(`an inbox that did not load says so, waits beside nothing, and comes back on retry at ${width}px`, async ({ page }) => {
		const fixture = new FailingInboxFixture();
		await openMessenger(page, width, fixture);
		if (width < 640) await openPhoneInbox(page);

		const panel = inboxPanel(page);
		await expect(panel.getByRole('alert')).toHaveText('수신함을 불러오지 못했습니다');
		await expect(page.locator('[data-message-skeleton]:visible')).toHaveCount(0);

		await panel.getByRole('button', { name: '다시 시도' }).click();
		await expect(panel.getByRole('alert')).toBeVisible();

		fixture.isFailing = false;
		await panel.getByRole('button', { name: '다시 시도' }).click();
		await expect(panel.locator('[data-inbox-entry]').first()).toContainText('로그인 화면 고쳤어요');
	});
}

test('returning to the inbox from a channel opens the newest item right away', async ({ page }) => {
	await openMessenger(page, 1280, new MessengerInboxFixture(), '/messenger?channel=channel-1');
	await expect(inboxPanel(page)).toBeHidden();

	await page.getByRole('button', { name: '수신함', exact: true }).click();

	await expect(inboxPanel(page)).toBeVisible();
	await expect(page.getByRole('button', { name: '글타래 광장', exact: true })).toBeVisible();
	await expect(page.getByRole('region', { name: '글타래' }).getByText('로그인 화면 고쳤어요')).toBeVisible();
});

test('the inbox opened before the linked channel has loaded stays open once it has', async ({ page }) => {
	const fixture = new MessengerInboxFixture();
	fixture.hold('person.conversations.list');
	fixture.hold('person.inbox.list');
	await openMessenger(page, 1280, fixture, '/messenger?channel=channel-1');
	await page.getByRole('button', { name: '수신함', exact: true }).click();
	await expect(inboxPanel(page)).toBeVisible();

	fixture.release('person.conversations.list');

	await expect(page.locator('[data-messenger-channel-list]').getByRole('button', { name: '광장', exact: true })).toBeVisible();
	fixture.release('person.inbox.list');
	await expect(inboxPanel(page).locator('[data-inbox-entry]')).toHaveCount(3);
});

test('reaching the end of the inbox brings the page before its oldest entry, then stops offering more', async ({ page }) => {
	const fixture = new PagedInboxFixture();
	await openMessenger(page, 1280, fixture);

	const panel = inboxPanel(page);
	await expect(panel.locator('[data-inbox-entry="channel-older-1"]')).toHaveText(/최견본.*채널\s*광장.*지난주 회의록이에요/s);
	expect(fixture.pagesAsked).toEqual(['2026-10-05T01:00:00.000Z']);
	await expect(panel.getByRole('status')).toHaveCount(0);
	await expect(panel.getByRole('button', { name: /더 보기/ })).toHaveCount(0);
});

test('an older page that fails says so where it would have been and loads from the same point when asked again', async ({ page }) => {
	const fixture = new FailingOlderInboxFixture();
	await openMessenger(page, 1280, fixture);
	const panel = inboxPanel(page);

	await expect(panel.getByRole('alert')).toHaveText(/이전 소식을 불러오지 못했습니다/);
	fixture.isOlderFailing = false;
	await panel.getByRole('button', { name: '다시 시도' }).click();

	await expect(panel.locator('[data-inbox-entry="channel-older-1"]')).toBeVisible();
	await expect(panel.getByRole('alert')).toHaveCount(0);
	expect(fixture.pagesAsked).toEqual(['2026-10-05T01:00:00.000Z']);
});

test('the unread view lists what the server holds unread, older than the whole inbox reaches', async ({ page }) => {
	const fixture = new OlderUnreadInboxFixture();
	await openMessenger(page, 1280, fixture);
	const panel = inboxPanel(page);
	await expect(panel.locator('[data-inbox-entry]')).toHaveCount(3);

	await panel.getByRole('tab', { name: '읽지 않음' }).click();

	await expect(panel.locator('[data-inbox-entry="direct-old-unread"]')).toContainText('지난달에 보낸 자료예요');
	await expect(panel.locator('[data-inbox-entry]')).toHaveCount(3);
	expect(fixture.unreadAsked).toHaveLength(1);
});

test('choosing a thread reply shows only that thread beside the inbox and marks only that thread read', async ({ page }) => {
	const fixture = await openMessenger(page, 1280);

	await inboxPanel(page).locator('[data-inbox-entry="reply-1"]').click();

	await expect(page.getByRole('button', { name: '글타래 광장', exact: true })).toBeVisible();
	const thread = page.getByRole('region', { name: '글타래' });
	await expect(thread.getByText('로그인 화면 고쳤어요')).toBeVisible();
	await expect(page.getByText('@이샘플 확인 부탁드려요').filter({ visible: true })).toHaveCount(1);
	await expect(inboxPanel(page)).toBeVisible();
	await expect.poll(() => fixture.marks).toContainEqual({ conversationID: 'channel-1', parentID: 'root-1', messageID: 'reply-1' });
	const inboxButton = page.getByRole('button', { name: '수신함', exact: true });
	await expect(page.getByRole('listitem').filter({ has: inboxButton })).toContainText('1');
	expect(fixture.marks).not.toContainEqual({ conversationID: 'channel-1', messageID: 'mention-1' });
});

test('the thread title leaves the inbox for the channel with that thread open', async ({ page }) => {
	await openMessenger(page, 1280);
	await inboxPanel(page).locator('[data-inbox-entry="reply-1"]').click();

	await page.getByRole('button', { name: '글타래 광장', exact: true }).click();

	await expect(inboxPanel(page)).toBeHidden();
	await expect(conversationHeader(page)).toBeVisible();
	await expect(page.getByRole('dialog').getByText('로그인 화면 고쳤어요')).toBeVisible();
});

test('a mention in a channel opens as its own thread', async ({ page }) => {
	await openMessenger(page, 1280);

	await inboxPanel(page).locator('[data-inbox-entry="mention-1"]').click();

	await expect(page.getByRole('region', { name: '글타래' }).getByText('@이샘플 확인 부탁드려요')).toBeVisible();
	await expect(page.getByText('배포 일정 공유드려요')).toBeHidden();
});

test('the direct message title leaves the inbox for that conversation', async ({ page }) => {
	await openMessenger(page, 1280);
	await inboxPanel(page).locator('[data-inbox-entry="direct-1"]').click();
	await expect(page.getByText('감사합니다').last()).toBeVisible();

	await page.getByRole('button', { name: '개인 메시지 · 박예시', exact: true }).click();

	await expect(inboxPanel(page)).toBeHidden();
	await expect(page.getByRole('button', { name: '개인 메시지 · 박예시', exact: true })).toBeHidden();
});

test('the inbox shows what arrived and names each place once the channel list answers', async ({ page }) => {
	const fixture = new MessengerInboxFixture();
	fixture.hold('person.conversations.list');
	await openMessenger(page, 1280, fixture);
	await expect.poll(() => fixture.requested.has('person.inbox.list')).toBe(true);
	const entries = inboxPanel(page).locator('[data-inbox-entry]');
	await expect(entries).toHaveCount(3);
	await expect(entries.first().locator('[data-slot="skeleton"]')).toBeVisible();
	await expect(entries.first().getByRole('button').first()).toBeDisabled();

	fixture.release('person.conversations.list');

	await expect(entries.first().getByRole('button').first()).toBeEnabled();
	await expect(entries).toHaveText([/글타래\s*광장/, /채널\s*광장/, /개인 메시지/]);
});

test('choosing a channel from the sidebar leaves the inbox', async ({ page }) => {
	await openMessenger(page, 1280);
	await expect(inboxPanel(page)).toBeVisible();

	await page.locator('[data-sidebar="menu-button"]').filter({ hasText: '광장' }).click();

	await expect(inboxPanel(page)).toBeHidden();
	await expect(conversationHeader(page)).toBeVisible();
});

async function leaveForAnotherPageAndComeBack(page: Page): Promise<void> {
	await page.evaluate(() => {
		const link = document.createElement('a');
		link.href = '/handoff/screen';
		document.body.appendChild(link);
		link.click();
	});
	await expect(page).toHaveURL(/\/handoff\/screen$/);
	await page.goBack();
	await expect(page).toHaveURL(/\/messenger/);
}

test('coming back to the messenger from another page shows the conversation that was open', async ({ page }) => {
	await openMessenger(page, 1280);
	await page.locator('[data-sidebar="menu-button"]').filter({ hasText: '광장' }).click();
	await expect(inboxPanel(page)).toBeHidden();

	await leaveForAnotherPageAndComeBack(page);

	await expect(conversationHeader(page)).toBeVisible();
	await expect(inboxPanel(page)).toBeHidden();
});

test('coming back to the messenger from another page shows the inbox that was open', async ({ page }) => {
	await openMessenger(page, 1280);
	await inboxPanel(page).locator('[data-inbox-entry="mention-1"]').click();
	await expect(page.getByRole('region', { name: '글타래' }).getByText('@이샘플 확인 부탁드려요')).toBeVisible();

	await leaveForAnotherPageAndComeBack(page);

	await expect(inboxPanel(page)).toBeVisible();
	await expect(page.getByRole('button', { name: '수신함', exact: true })).toHaveAttribute('data-active', 'true');
});

test('choosing a channel tag inside an inbox entry opens that channel', async ({ page }) => {
	await openMessenger(page, 1280);
	await expect(inboxPanel(page)).toBeVisible();

	await inboxPanel(page).getByRole('button', { name: '광장', exact: true }).first().click();

	await expect(inboxPanel(page)).toBeHidden();
	await expect(conversationHeader(page)).toBeVisible();
});

test('a medium window collapses the channel sidebar while the inbox is open so the conversation stays readable', async ({ page }) => {
	await openMessenger(page, 800);
	await expect(inboxPanel(page)).toBeVisible();
	await expect(conversationHeader(page)).toBeVisible();

	const headerBox = await conversationHeader(page).locator('xpath=ancestor::header').boundingBox();
	expect(headerBox?.width ?? 0).toBeGreaterThanOrEqual(350);

	await inboxPanel(page).getByRole('button', { name: '채널 목록 열기' }).click();
	await expect(page.locator('[data-slot="sheet-content"]').getByRole('button', { name: '광장', exact: true })).toBeVisible();
});

test('a tapped message notification leaves the open inbox for its conversation', async ({ page }) => {
	await openMessenger(page, 1280);
	await expect(inboxPanel(page).locator('[data-inbox-entry]')).toHaveCount(3);

	await page.evaluate(async () => {
		const cache = await caches.open('internkim-notification-destination');
		await cache.put('/internkim/notification-destination', new Response('/messenger/?channel=channel-1'));
		window.dispatchEvent(new Event('focus'));
	});

	await expect(inboxPanel(page)).toBeHidden();
	await expect(conversationHeader(page)).toBeVisible();
});

test('a tapped notification for a thread reply opens that thread at the reply', async ({ page }) => {
	await openMessenger(page, 390);
	await openPhoneInbox(page);
	await expect(inboxPanel(page).locator('[data-inbox-entry]')).toHaveCount(3);

	await page.evaluate(async () => {
		const cache = await caches.open('internkim-notification-destination');
		await cache.put('/internkim/notification-destination', new Response('/messenger/?channel=channel-1&message=reply-1'));
		window.dispatchEvent(new Event('focus'));
	});

	await expect(page.getByRole('region', { name: '글타래' }).getByText('로그인 화면 고쳤어요')).toBeVisible();
	await expect(page).not.toHaveURL(/message=/);
});

test('a thread reply notification tapped in another conversation opens that thread', async ({ page }) => {
	await openMessenger(page, 390, new MessengerInboxFixture(), '/messenger/?channel=dm-1');
	await expect(page.getByText('감사합니다').first()).toBeVisible();

	await page.evaluate(async () => {
		const cache = await caches.open('internkim-notification-destination');
		await cache.put('/internkim/notification-destination', new Response('/messenger/?channel=channel-1&message=reply-1'));
		window.dispatchEvent(new Event('focus'));
	});

	await expect(page.getByRole('region', { name: '글타래' }).getByText('로그인 화면 고쳤어요')).toBeVisible();
	await expect(page).toHaveURL(/channel=channel-1/);
	await expect(page).not.toHaveURL(/message=/);
});

test('an app opened from a thread reply notification starts in that thread', async ({ page }) => {
	await openMessenger(page, 390, new MessengerInboxFixture(), '/messenger/?channel=channel-1&message=reply-1');

	await expect(page.getByRole('region', { name: '글타래' }).getByText('로그인 화면 고쳤어요')).toBeVisible();
	await expect(page).not.toHaveURL(/message=/);
});

test('a notification for a channel message opens the channel without a thread', async ({ page }) => {
	await openMessenger(page, 390, new MessengerInboxFixture(), '/messenger/?channel=channel-1&message=mention-1');

	await expect(page.getByText('@이샘플 확인 부탁드려요')).toBeVisible();
	await expect(page.getByRole('region', { name: '글타래' })).toHaveCount(0);
});

test('on a phone messenger opens to the full-screen channel list and can open the inbox or a channel', async ({ page }) => {
	await openMessenger(page, 390);
	await expect(fullScreenChannelList(page)).toBeVisible();
	await expect(inboxPanel(page)).toBeHidden();

	await openPhoneInbox(page);
	const panel = inboxPanel(page);
	await panel.locator('[data-inbox-entry="direct-1"]').click();

	await expect(panel).toBeHidden();
	await expect(page.getByText('감사합니다').first()).toBeVisible();

	await page.getByRole('button', { name: '채널 목록 열기' }).click();
	await expect(fullScreenChannelList(page)).toBeVisible();
	await expect(page).toHaveURL(/\/messenger\/?$/);
});

test('on a phone a swipe to the right across the inbox returns to the full-screen channel list', async ({ page }) => {
	await openMessenger(page, 390);
	await openPhoneInbox(page);

	await swipeSideways(inboxPanel(page).locator('[data-inbox-entry="direct-1"]'), 2, 220);

	await expect(fullScreenChannelList(page)).toBeVisible();
	await expect(inboxPanel(page)).toBeHidden();
});

test('on a phone a mention in a channel opens in the channel among its neighbours', async ({ page }) => {
	await openMessenger(page, 390);
	await openPhoneInbox(page);

	await inboxPanel(page).locator('[data-inbox-entry="mention-1"]').click();

	await expect(page.getByText('@이샘플 확인 부탁드려요')).toBeVisible();
	await expect(page.getByText('배포 일정 공유드려요')).toBeVisible();
	await expect(page.getByRole('region', { name: '글타래' })).toHaveCount(0);
});

test('on a phone a thread reply still opens its thread', async ({ page }) => {
	await openMessenger(page, 390);
	await openPhoneInbox(page);

	await inboxPanel(page).locator('[data-inbox-entry="reply-1"]').click();

	await expect(page.getByRole('region', { name: '글타래' }).getByText('로그인 화면 고쳤어요')).toBeVisible();
});

class ConversationSearchFixture extends MessengerInboxFixture {
	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability !== 'person.messages.search') return super.host(capability, body);
		return { status: 200, body: { matches: [messages['channel-1'][0]] } };
	}
}

test('on a phone a chosen search result closes the search and shows its message', async ({ page }) => {
	await openMessenger(page, 390, new ConversationSearchFixture());
	await openPhoneInbox(page);
	await inboxPanel(page).locator('[data-inbox-entry="mention-1"]').click();
	await page.getByRole('button', { name: '대화 검색' }).click();
	const search = page.getByRole('complementary', { name: '대화 검색' });
	await search.getByRole('textbox').fill('배포');
	await search.getByRole('button', { name: /배포 일정/ }).click();

	await expect(search).toBeHidden();
	await expect(page.getByText('배포 일정 공유드려요')).toBeInViewport();
});

test('on a phone dragging the search results puts the keyboard away', async ({ page }) => {
	await openMessenger(page, 390, new ConversationSearchFixture());
	await openPhoneInbox(page);
	await inboxPanel(page).locator('[data-inbox-entry="mention-1"]').click();
	await page.getByRole('button', { name: '대화 검색' }).click();
	const search = page.getByRole('complementary', { name: '대화 검색' });
	const field = search.getByRole('textbox');
	await field.fill('배포');
	await expect(search.getByRole('button', { name: /배포 일정/ })).toBeVisible();
	await expect(field).toBeFocused();

	await search.getByRole('list').evaluate((list) => {
		const at = (clientY: number) => [new Touch({ identifier: 1, target: list, clientX: 100, clientY })];
		list.dispatchEvent(new TouchEvent('touchstart', { touches: at(300), bubbles: true }));
		list.dispatchEvent(new TouchEvent('touchmove', { touches: at(280), bubbles: true }));
	});

	await expect(field).not.toBeFocused();
});

for (const width of everyScreen) {
	test(`a profile opened from a thread shows in front of the thread at ${width}px`, async ({ page }) => {
		await openMessenger(page, width, new MessengerInboxFixture(), '/messenger?channel=channel-1');
		await page.getByRole('button', { name: /1개 답글/ }).click();
		const reply = page.getByText('로그인 화면 고쳤어요');
		await expect(reply).toBeVisible();

		await page.locator('[data-message-id="reply-1"]').getByRole('button', { name: /: 박예시$/ }).click();

		const profile = page.getByTestId('messenger-person-profile');
		await expect(profile).toBeVisible();
		await expect.poll(() => profile.evaluate((element) => {
			const box = element.getBoundingClientRect();
			return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + 40));
		})).toBe(true);
	});
}

test('on a phone the conversation behind the channel list or inbox is not marked read', async ({ page }) => {
	const fixture = await openMessenger(page, 390);
	await expect(fullScreenChannelList(page)).toBeVisible();
	await page.waitForTimeout(500);
	expect(fixture.marks).toEqual([]);

	await openPhoneInbox(page);
	await expect(inboxPanel(page).locator('[data-inbox-entry]')).toHaveCount(3);
	await page.waitForTimeout(500);
	expect(fixture.marks).toEqual([]);

	await inboxPanel(page).locator('[data-inbox-entry="mention-1"]').click();
	await expect.poll(() => fixture.marks.map((mark) => mark.conversationID)).toContain('channel-1');
});

test('switching away to another app tab and returning to messenger restores the last channel', async ({ page }) => {
	await openMessenger(page, 390);
	await fullScreenChannelList(page).getByRole('button', { name: '광장', exact: true }).click();
	await expect(page.getByText('배포 일정 공유드려요').first()).toBeVisible();

	await page.getByRole('navigation').getByRole('link', { name: '업무' }).click();
	await expect(page).toHaveURL(/\/task/);

	await page.getByRole('navigation').getByRole('link', { name: '메신저' }).click();
	await expect(page.getByText('배포 일정 공유드려요').first()).toBeVisible();
	await expect(fullScreenChannelList(page)).toBeHidden();
});

test('on desktop returning to messenger restores the chosen inbox entry', async ({ page }) => {
	await openMessenger(page, 1280);
	await inboxPanel(page).locator('[data-inbox-entry="direct-1"]').click();
	await expect(page.getByText('감사합니다').last()).toBeVisible();

	await page.getByRole('link', { name: '업무' }).click();
	await expect(page).toHaveURL(/\/task/);

	await page.getByRole('link', { name: '메신저' }).click();
	await expect(inboxPanel(page)).toBeVisible();
	await expect(page.getByText('감사합니다').last()).toBeVisible();
});

test('a thread opened in its channel is read through its latest reply, apart from the channel', async ({ page }) => {
	const fixture = await openMessenger(page, 1280, new MessengerInboxFixture(), '/messenger?channel=channel-1');
	await expect.poll(() => fixture.marks).toContainEqual({ conversationID: 'channel-1', messageID: 'mention-1' });

	await page.getByRole('button', { name: /1개 답글/ }).click();

	await expect(page.getByRole('dialog', { name: '글타래' }).getByText('로그인 화면 고쳤어요')).toBeVisible();
	await expect.poll(() => fixture.marks).toContainEqual({ conversationID: 'channel-1', parentID: 'root-1', messageID: 'reply-1' });
});

test('a long inbox stays inside its panel instead of lengthening the page', async ({ page }) => {
	await openMessenger(page, 1280, new LongInboxFixture());
	await expect(inboxPanel(page).locator('[data-inbox-entry]')).toHaveCount(43);

	await inboxPanel(page).locator('[data-inbox-entry="direct-1"]').click();

	const documentBox = await page.evaluate(() => ({ scrollHeight: document.documentElement.scrollHeight, clientHeight: document.documentElement.clientHeight, scrollTop: document.documentElement.scrollTop }));
	expect(documentBox.scrollHeight).toBe(documentBox.clientHeight);
	expect(documentBox.scrollTop).toBe(0);
});

async function boxOf(locator: Locator) {
	await expect(locator).toBeVisible();
	const box = await locator.boundingBox();
	if (!box) throw new Error('a visible inbox row has no box');
	return box;
}

async function captureInbox(page: Page, name: string) {
	const directory = process.env.LOADING_CAPTURE_DIR;
	if (!directory) return;
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({ path: `${directory}/${name}.png`, animations: 'disabled' });
}

for (const width of everyScreen) {
	test(`the inbox skeleton holds the rows the inbox settles into at ${width}px`, async ({ page }) => {
		const fixture = new MessengerInboxFixture();
		fixture.hold('person.inbox.list');
		await openMessenger(page, width, fixture);
		if (width < 640) await openPhoneInbox(page);
		await expect.poll(() => fixture.requested.has('person.inbox.list')).toBe(true);
		await expect(inboxPanel(page).getByRole('status')).toBeVisible();
		await captureInbox(page, `inbox-${width}-pending`);
		const skeleton = inboxPanel(page).locator('[data-inbox-skeleton-row]');
		const pendingFirst = await boxOf(skeleton.first());
		const pendingSecond = await boxOf(skeleton.nth(1));

		fixture.release('person.inbox.list');
		const entries = inboxPanel(page).locator('[data-inbox-entry]');
		await expect(entries.first()).toBeVisible();
		await captureInbox(page, `inbox-${width}-ready`);
		const readyFirst = await boxOf(entries.first());
		const readySecond = await boxOf(entries.nth(1));

		for (const [pending, ready] of [[pendingFirst, readyFirst], [pendingSecond, readySecond]]) {
			expect(Math.abs(pending.y - ready.y)).toBeLessThanOrEqual(1);
			expect(Math.abs(pending.height - ready.height)).toBeLessThanOrEqual(1);
			expect(Math.abs(pending.x - ready.x)).toBeLessThanOrEqual(1);
		}
	});
}

test('a mention read in its channel stops counting as unread in the inbox', async ({ page }) => {
	const fixture = new MessengerInboxFixture();
	fixture.hold('person.messages.list');
	await openMessenger(page, 1280, fixture, '/messenger?channel=channel-1');
	const inboxItem = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: '수신함', exact: true }) });
	await expect(inboxItem).toContainText('2');

	fixture.release('person.messages.list');

	await expect.poll(() => fixture.marks).toContainEqual({ conversationID: 'channel-1', messageID: 'mention-1' });
	await expect(inboxItem).toContainText('1');
});


test('a muted conversation leaves both the inbox list and the inbox badge', async ({ page }) => {
	const inboxBodies: Record<string, unknown>[] = [];
	class MutedChannelInboxFixture extends MessengerInboxFixture {
		tool(name: string, input: Record<string, unknown>): unknown {
			if (name === 'notification_settings_get') {
				return { categories: [], attendanceReach: 'everyone', taskReach: 'team', mutedConversationIDs: ['channel-1'] };
			}
			return super.tool(name, input);
		}

		host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
			if (capability === 'person.inbox.list') inboxBodies.push(body);
			return super.host(capability, body);
		}
	}
	await openMessenger(page, 1280, new MutedChannelInboxFixture());

	const panel = inboxPanel(page);
	await expect(panel.locator('[data-inbox-entry]')).toHaveText([/박예시.*개인 메시지.*감사합니다/s]);
	await expect(
		page.getByRole('listitem').filter({ has: page.getByRole('button', { name: '수신함', exact: true }) }).locator('[data-sidebar="menu-badge"]')
	).toHaveCount(0);
	await expect.poll(() => inboxBodies).toEqual([{ excludeConversationIDs: ['channel-1'] }]);
});

