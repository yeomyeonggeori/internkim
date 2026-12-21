import { expect, test, type Locator, type Page } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from '../shell/workspace-loading-fixture';

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

const readerMemberID = '10000000-0000-4000-8000-000000000001';
const parkMemberID = '30000000-0000-4000-8000-000000000002';
const choiMemberID = '30000000-0000-4000-8000-000000000003';

const conversations = [
	{ id: 'channel-1', name: '광장', kind: 'group', isPrivate: false, participantExternalIDs: ['pk-reader', 'pk-park', 'pk-choi'] },
	{ id: 'dm-park', name: '박예시', kind: 'dm', isPrivate: true, participantExternalIDs: ['pk-reader', 'pk-park'] },
	{ id: 'dm-choi', name: '최견본', kind: 'dm', isPrivate: true, participantExternalIDs: ['pk-reader', 'pk-choi'] }
];

const people = [
	{ externalID: 'pk-reader', name: '이샘플' },
	{ externalID: 'pk-park', name: '박예시' },
	{ externalID: 'pk-choi', name: '최견본' }
];

const members = [
	{ id: readerMemberID, name: '이샘플', email: 'member@example.com', messenger: { buzz: 'pk-reader' }, is_admin: true },
	{ id: parkMemberID, name: '박예시', email: 'park@example.com', messenger: { buzz: 'pk-park' }, is_admin: false },
	{ id: choiMemberID, name: '최견본', email: 'choi@example.com', messenger: { buzz: 'pk-choi' }, is_admin: false }
];

const messageFromPark = {
	id: 'park-1',
	conversationID: 'dm-park',
	authorExternalID: 'pk-park',
	body: '회의 자료 보셨어요?',
	postedAt: '2026-10-06T01:00:00.000Z',
	reactions: [],
	attachments: []
};

type InboxItem = { reason: string; isUnread: boolean; message: typeof messageFromPark };

const unreadFromPark: InboxItem = { reason: 'direct', isUnread: true, message: { ...messageFromPark, id: 'park-2', body: '박예시의 새 소식' } };
const unreadFromChoi: InboxItem = {
	reason: 'direct',
	isUnread: true,
	message: { ...messageFromPark, id: 'choi-1', conversationID: 'dm-choi', authorExternalID: 'pk-choi', body: '최견본의 새 소식' }
};

class BlockFixture extends WorkspaceLoadingFixture {
	readonly blockCalls: { name: string; input: Record<string, unknown> }[] = [];

	readonly blockedAtStart: { memberID: string; name: string; blockedAt: string }[];

	readonly inboxItems: InboxItem[];

	constructor(blockedAtStart: { memberID: string; name: string; blockedAt: string }[] = [], inboxItems: InboxItem[] = []) {
		super();
		this.blockedAtStart = blockedAtStart;
		this.inboxItems = inboxItems;
	}

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.conversations.list') return { status: 200, body: { conversations } };
		if (capability === 'person.people.list') return { status: 200, body: { people } };
		if (capability === 'person.inbox.list') return { status: 200, body: { items: this.inboxItems } };
		if (capability === 'person.messages.list') {
			const shown = body.conversationID === 'dm-park' ? [messageFromPark] : [];
			return { status: 200, body: { messages: shown, hasMoreBefore: false } };
		}
		if (capability === 'person.message.send') return { status: 403, body: { error: 'the recipient blocked the sender', reason: 'blocked' } };
		return super.host(capability, body);
	}

	tool(name: string, input: Record<string, unknown>): unknown {
		if (name === 'conversation_block_list') return { blockedMembers: this.blockedAtStart };
		if (name === 'conversation_block_add' || name === 'conversation_block_delete') {
			this.blockCalls.push({ name, input });
			return {};
		}
		return super.tool(name, input);
	}
}

const parkBlockedEarlier = { memberID: parkMemberID, name: '박예시', blockedAt: '2026-10-05T01:00:00.000Z' };

class UnreadBlockFixture extends BlockFixture {
	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability !== 'person.conversations.list') return super.host(capability, body);
		const unreadByConversation: Record<string, number> = { 'dm-park': 2, 'dm-choi': 1 };
		const counted = conversations.map((conversation) => ({ ...conversation, unread: { status: 'exact', value: unreadByConversation[conversation.id] ?? 0 } }));
		return { status: 200, body: { conversations: counted } };
	}
}

class ThreadBlockFixture extends BlockFixture {
	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability !== 'person.messages.list' || body.conversationID !== 'dm-park') return super.host(capability, body);
		const reply = { ...messageFromPark, id: 'park-reply', parentID: messageFromPark.id, body: '자료는 공유 폴더에 있어요', postedAt: '2026-10-06T01:05:00.000Z' };
		return { status: 200, body: { messages: [messageFromPark, reply], hasMoreBefore: false } };
	}
}

class BlockedBacklogFixture extends BlockFixture {
	readonly excludedAsked: unknown[] = [];

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability !== 'person.inbox.list') return super.host(capability, body);
		const excluded = Array.isArray(body.excludeConversationIDs) ? body.excludeConversationIDs : [];
		this.excludedAsked.push(excluded);
		if (excluded.includes('dm-park')) return { status: 200, body: { items: [unreadFromChoi], hasMoreBefore: false } };
		return { status: 200, body: { items: [unreadFromPark], hasMoreBefore: true } };
	}
}

async function openPage(page: Page, path: string, fixture: BlockFixture): Promise<BlockFixture> {
	await page.setViewportSize({ width: 1280, height: 900 });
	await prepareWorkspaceLoading(page, fixture);
	await page.route('http://127.0.0.1:56801/rest/v1/member?**', async (route) => {
		if (route.request().url().includes('user_id=eq.')) return route.fallback();
		await route.fulfill({ json: members });
	});
	await page.goto(path);
	return fixture;
}

function openConversation(page: Page, conversationID: string, fixture = new BlockFixture()): Promise<BlockFixture> {
	return openPage(page, `/messenger/?channel=${conversationID}`, fixture);
}

function messengerRailDot(page: Page): Locator {
	const railItem = page.locator('[data-app-rail] [data-sidebar="menu-item"]').filter({ has: page.getByRole('link', { name: '메신저', exact: true }) });
	return railItem.getByTestId('app-rail-nav-dot');
}

const rowNamed = (page: Page, name: string) => page.locator('[data-sidebar="menu-item"]').filter({ hasText: name });

function composerOf(page: Page) {
	return page.getByRole('combobox', { name: '메시지를 입력하세요' });
}

test('blocking a partner from the conversation menu takes the row away and closes the composer until unblocked', async ({ page }) => {
	const fixture = await openConversation(page, 'dm-park');
	await expect(page.getByText('회의 자료 보셨어요?')).toBeVisible();

	await rowNamed(page, '박예시').click({ button: 'right' });
	await expect(page.getByRole('menuitem', { name: '신고하기' })).toBeVisible();
	await page.getByRole('menuitem', { name: '차단하기' }).click();
	const confirmation = page.getByRole('alertdialog', { name: '박예시 님을 차단할까요?' });
	await expect(confirmation.getByText('상대에게 따로 알리지 않습니다.')).toBeVisible();
	await confirmation.getByRole('button', { name: '차단하기' }).click();

	await expect.poll(() => fixture.blockCalls).toEqual([{ name: 'conversation_block_add', input: { memberID: parkMemberID } }]);
	await expect(page.getByText('박예시 님을 차단했습니다.')).toBeVisible();
	await expect(rowNamed(page, '박예시')).toHaveCount(0);
	await expect(rowNamed(page, '최견본')).toBeVisible();
	await expect(page.getByRole('heading', { name: '박예시 님을 차단했습니다' })).toBeVisible();
	await expect(page.getByText('회의 자료 보셨어요?')).toBeVisible();
	await expect(composerOf(page)).toHaveCount(0);

	await page.getByRole('button', { name: '차단 풀기' }).click();

	await expect.poll(() => fixture.blockCalls.at(-1)).toEqual({ name: 'conversation_block_delete', input: { memberID: parkMemberID } });
	await expect(composerOf(page)).toBeVisible();
	await expect(page.getByRole('heading', { name: '박예시 님을 차단했습니다' })).toHaveCount(0);
	await expect(rowNamed(page, '박예시')).toBeVisible();
});

test('a channel row offers neither report nor block', async ({ page }) => {
	await openConversation(page, 'channel-1');

	await rowNamed(page, '광장').click({ button: 'right' });
	await expect(page.getByRole('menuitem').first()).toBeVisible();
	await expect(page.getByRole('menuitem', { name: '신고하기' })).toHaveCount(0);
	await expect(page.getByRole('menuitem', { name: '차단하기' })).toHaveCount(0);
});

test('a message to someone who blocked the sender says it cannot be sent and offers no retry', async ({ page }) => {
	await openConversation(page, 'dm-choi');
	const composer = composerOf(page);

	await composer.click();
	await composer.pressSequentially('자료 확인 부탁해요');
	await composer.press('Enter');

	await expect(page.getByText('이 대화에는 메시지를 보낼 수 없습니다.')).toBeVisible();
	await expect(page.getByRole('button', { name: '다시 전송' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: '삭제', exact: true })).toBeVisible();
});

test('a blocked partner\'s conversation opened by its address shows the banner in place of the composer', async ({ page }) => {
	await openConversation(page, 'dm-park', new BlockFixture([parkBlockedEarlier]));

	await expect(page.getByRole('heading', { name: '박예시 님을 차단했습니다' })).toBeVisible();
	await expect(composerOf(page)).toHaveCount(0);
	await expect(rowNamed(page, '박예시')).toHaveCount(0);

	await page.getByText('회의 자료 보셨어요?').click({ button: 'right' });
	await expect(page.getByRole('menuitem', { name: '내용 복사', exact: true })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: '답글', exact: true })).toHaveCount(0);
});

test('blocking a partner takes their news out of the inbox and its unread count', async ({ page }) => {
	await openConversation(page, 'channel-1', new BlockFixture([], [unreadFromPark, unreadFromChoi]));
	const inboxButton = page.getByRole('button', { name: '수신함', exact: true });
	const inboxEntry = page.getByRole('listitem').filter({ has: inboxButton });
	await expect(inboxEntry).toContainText('2');

	await rowNamed(page, '박예시').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '차단하기' }).click();
	await page.getByRole('alertdialog', { name: '박예시 님을 차단할까요?' }).getByRole('button', { name: '차단하기' }).click();

	await expect(inboxEntry).toContainText('1');
	await expect(inboxEntry).not.toContainText('2');
	await inboxButton.click();
	const inbox = page.getByRole('complementary', { name: '수신함' });
	await expect(inbox.getByText('최견본의 새 소식')).toBeVisible();
	await expect(inbox.getByText('박예시의 새 소식')).toHaveCount(0);

	await inbox.getByRole('tab', { name: '읽지 않음' }).click();
	await expect(inbox.getByText('최견본의 새 소식')).toBeVisible();
	await expect(inbox.getByText('박예시의 새 소식')).toHaveCount(0);
});

test('the rail leaves a blocked partner\'s unread messages out of the messenger count', async ({ page }) => {
	await openConversation(page, 'channel-1', new UnreadBlockFixture([parkBlockedEarlier]));

	await expect(messengerRailDot(page)).toHaveText(/^읽지 않은 메시지\s*1$/);
	await expect(rowNamed(page, '박예시')).toHaveCount(0);
});

test('the rail leaves a blocked partner\'s unread messages out while the messenger is closed', async ({ page }) => {
	await openPage(page, '/example-co/memory', new UnreadBlockFixture([parkBlockedEarlier]));

	await expect(messengerRailDot(page)).toHaveText(/^읽지 않은 메시지\s*1$/);
});

test('a thread opened in a blocked partner\'s conversation shows the banner where the reply box was', async ({ page }) => {
	await openConversation(page, 'dm-park', new ThreadBlockFixture([parkBlockedEarlier]));
	await expect(page.getByRole('heading', { name: '박예시 님을 차단했습니다' })).toBeVisible();

	await page.getByRole('button', { name: /1개 답글/ }).click();

	const thread = page.getByRole('dialog', { name: '글타래' });
	await expect(thread.getByText('자료는 공유 폴더에 있어요')).toBeVisible();
	await expect(thread.getByRole('heading', { name: '박예시 님을 차단했습니다' })).toBeVisible();
	await expect(thread.getByRole('combobox', { name: '답글을 입력하세요' })).toHaveCount(0);
});

test('reporting a partner a second time says it was already reported and closes the dialog', async ({ page }) => {
	await openConversation(page, 'dm-park');
	await page.route('**/api/v1/tools/conversation_report_add/invoke', (route) =>
		route.fulfill({ status: 409, json: { error: 'refused by the fixture', errorCode: 'already_reported' } })
	);

	await rowNamed(page, '박예시').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '신고하기' }).click();
	const dialog = page.getByRole('dialog', { name: '박예시 님 신고하기' });
	await dialog.getByRole('button', { name: '신고하기' }).click();

	await expect(page.getByText('이미 신고했습니다.')).toBeVisible();
	await expect(dialog).toHaveCount(0);
});

test('a blocked partner\'s backlog filling the newest inbox page does not hide the older news of others', async ({ page }) => {
	const fixture = new BlockedBacklogFixture([parkBlockedEarlier]);
	await openConversation(page, 'channel-1', fixture);
	await expect.poll(() => fixture.excludedAsked.at(-1)).toEqual(['dm-park']);
	const inboxEntry = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: '수신함', exact: true }) });
	await expect(inboxEntry).toContainText('1');

	await page.getByRole('button', { name: '수신함', exact: true }).click();
	const inbox = page.getByRole('complementary', { name: '수신함' });
	await expect(inbox.getByText('최견본의 새 소식')).toBeVisible();
	await expect(inbox.getByText('박예시의 새 소식')).toHaveCount(0);
});
