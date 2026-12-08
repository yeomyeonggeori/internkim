import { expect, test, type Page } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from '../shell/workspace-loading-fixture';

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
	{ reason: 'mention', isUnread: false, message: { id: 'direct-1', conversationID: 'dm-1', authorExternalID: 'pk-park', body: '감사합니다', postedAt: '2026-10-05T01:00:00.000Z' } }
];

class MessengerInboxFixture extends WorkspaceLoadingFixture {
	readonly marks: Record<string, unknown>[] = [];

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.conversations.list') return { status: 200, body: { conversations } };
		if (capability === 'person.people.list') return { status: 200, body: { people } };
		if (capability === 'person.inbox.list') return { status: 200, body: { items: inbox } };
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

class ReadEverythingFixture extends MessengerInboxFixture {
	timesEverythingMarkedRead = 0;

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.read_state.mark_all') {
			this.timesEverythingMarkedRead += 1;
			return { status: 200, body: {} };
		}
		if (capability === 'person.inbox.list' && this.timesEverythingMarkedRead > 0) {
			return { status: 200, body: { items: inbox.map((entry) => ({ ...entry, isUnread: false })) } };
		}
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

test('the inbox opens first and gathers unread threads and the messages that call on the reader, newest first', async ({ page }) => {
	await openMessenger(page, 1280);

	const panel = inboxPanel(page);
	await expect(panel.locator('[data-inbox-entry]')).toHaveText([/박예시.*Thread in # 광장.*로그인 화면 고쳤어요/s, /최견본.*Channel # 광장/s, /박예시.*DM from 박예시.*감사합니다/s]);
	const inboxButton = page.getByRole('button', { name: '수신함', exact: true });
	await expect(inboxButton).toHaveAttribute('data-active', 'true');
	await expect(page.getByText('항목을 고르세요')).toBeVisible();
	await expect(conversationHeader(page)).toBeHidden();
	await expect(page.getByRole('listitem').filter({ has: inboxButton })).toContainText('2');

	await panel.getByRole('tab', { name: '안 읽음' }).click();
	await expect(panel.locator('[data-inbox-entry]')).toHaveCount(2);
});

test('choosing a thread reply shows only that thread beside the inbox and marks only that thread read', async ({ page }) => {
	const fixture = await openMessenger(page, 1280);

	await inboxPanel(page).locator('[data-inbox-entry="reply-1"]').click();

	await expect(page.getByRole('button', { name: 'Thread in #광장', exact: true })).toBeVisible();
	const thread = page.getByRole('region', { name: '글타래' });
	await expect(thread.getByText('로그인 화면 고쳤어요')).toBeVisible();
	await expect(page.getByText('@이샘플 확인 부탁드려요').filter({ visible: true })).toHaveCount(1);
	await expect(inboxPanel(page)).toBeVisible();
	await expect.poll(() => fixture.marks).toContainEqual({ conversationID: 'channel-1', parentID: 'root-1', messageID: 'reply-1' });
	const inboxButton = page.getByRole('button', { name: '수신함', exact: true });
	await expect(page.getByRole('listitem').filter({ has: inboxButton })).toContainText('1');
	expect(fixture.marks).not.toContainEqual({ conversationID: 'channel-1', messageID: 'mention-1' });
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

	await page.getByRole('button', { name: 'DM from 박예시', exact: true }).click();

	await expect(inboxPanel(page)).toBeHidden();
	await expect(page.getByRole('button', { name: 'DM from 박예시', exact: true })).toBeHidden();
});

test('choosing a channel from the sidebar leaves the inbox', async ({ page }) => {
	await openMessenger(page, 1280);
	await expect(inboxPanel(page)).toBeVisible();

	await page.getByRole('button', { name: '광장', exact: true }).click();

	await expect(inboxPanel(page)).toBeHidden();
	await expect(conversationHeader(page)).toBeVisible();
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

test('on a phone the inbox fills the screen until an entry is chosen', async ({ page }) => {
	await openMessenger(page, 390);
	const panel = inboxPanel(page);
	await expect(panel).toBeVisible();

	await panel.locator('[data-inbox-entry="direct-1"]').click();

	await expect(panel).toBeHidden();
	await expect(page.getByText('감사합니다').first()).toBeVisible();
});

class ConversationSearchFixture extends MessengerInboxFixture {
	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability !== 'person.messages.search') return super.host(capability, body);
		return { status: 200, body: { matches: [messages['channel-1'][0]] } };
	}
}

test('on a phone a chosen search result closes the search and shows its message', async ({ page }) => {
	await openMessenger(page, 390, new ConversationSearchFixture());
	await inboxPanel(page).locator('[data-inbox-entry="mention-1"]').click();
	await page.getByRole('button', { name: '대화 검색' }).click();
	const search = page.getByRole('complementary', { name: '대화 검색' });
	await search.getByRole('textbox').fill('배포');
	await search.getByRole('button', { name: /배포 일정/ }).click();

	await expect(search).toBeHidden();
	await expect(page.getByText('배포 일정 공유드려요')).toBeInViewport();
});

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

test('marking everything read clears every unread mark at once and leaves nothing more to mark', async ({ page }) => {
	const fixture = new ReadEverythingFixture();
	await openMessenger(page, 1280, fixture);
	const panel = inboxPanel(page);
	const markAllRead = panel.getByRole('button', { name: '모두 읽음' });
	await expect(panel.locator('[data-inbox-entry]')).toHaveCount(3);

	await markAllRead.click();

	await expect(markAllRead).toBeDisabled();
	await panel.getByRole('tab', { name: '안 읽음' }).click();
	await expect(panel.getByText('안 읽은 소식이 없어요')).toBeVisible();
	await expect(page.getByRole('listitem').filter({ has: page.getByRole('button', { name: '수신함', exact: true }) })).not.toContainText('2');
	expect(fixture.timesEverythingMarkedRead).toBe(1);
});
