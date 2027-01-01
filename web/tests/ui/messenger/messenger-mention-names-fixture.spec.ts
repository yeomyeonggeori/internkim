import { expect, test, type Page } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from '../shell/workspace-loading-fixture';

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

const conversations = [
	{ id: 'channel-1', name: '광장', kind: 'group', isPrivate: false, participantExternalIDs: ['pk-reader', 'pk-park', 'pk-agent'] }
];

const members = [
	{ id: '10000000-0000-4000-8000-000000000001', name: '샘플 이', email: 'member@example.com', messenger: { buzz: 'pk-reader' }, is_admin: true },
	{ id: '30000000-0000-4000-8000-000000000002', name: '예시 박', email: 'park@example.com', messenger: { buzz: 'pk-park' }, is_admin: false }
];

function agentMessage(id: string, body: string, mentions: { externalIDs: string[]; isEveryone: boolean }) {
	return { id, conversationID: 'channel-1', authorExternalID: 'pk-agent', body, postedAt: '2026-10-06T01:00:00.000Z', mentions, reactions: [], attachments: [] };
}

class MentionNamesFixture extends WorkspaceLoadingFixture {
	constructor(private readonly messages: ReturnType<typeof agentMessage>[]) {
		super();
	}

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.conversations.list') return { status: 200, body: { conversations } };
		if (capability === 'person.people.list') return { status: 200, body: { people: [], agentExternalID: 'pk-agent' } };
		if (capability === 'person.inbox.list') return { status: 200, body: { items: [] } };
		if (capability === 'person.messages.list') return { status: 200, body: { messages: this.messages, hasMoreBefore: false } };
		return super.host(capability, body);
	}
}

async function openChannelWith(page: Page, messages: ReturnType<typeof agentMessage>[]) {
	await page.setViewportSize({ width: 1280, height: 900 });
	await prepareWorkspaceLoading(page, new MentionNamesFixture(messages));
	await page.route('http://127.0.0.1:56801/rest/v1/member?**', async (route) => {
		if (route.request().url().includes('user_id=eq.')) return route.fallback();
		await route.fulfill({ json: members });
	});
	await page.goto('/messenger/?channel=channel-1');
}

const calledPark = { externalIDs: ['pk-park'], isEveryone: false };

test('a name written in either order is drawn as a mention in the order the reader uses', async ({ page }) => {
	await openChannelWith(page, [
		agentMessage('korean-order', '@박예시 님, 공유드립니다', calledPark),
		agentMessage('recorded-order', '@예시 박 님, 확인 부탁드립니다', calledPark)
	]);

	for (const messageID of ['korean-order', 'recorded-order']) {
		await expect(page.locator(`[data-message-id="${messageID}"]`).getByRole('button', { name: '@박예시', exact: true })).toBeVisible();
	}
});

test('the same name in a message that called on nobody stays plain text', async ({ page }) => {
	await openChannelWith(page, [agentMessage('called-nobody', '@박예시 님, 공유드립니다', { externalIDs: [], isEveryone: false })]);

	await expect(page.getByText('@박예시 님, 공유드립니다')).toBeVisible();
	await expect(page.locator('[data-message-id="called-nobody"]').getByRole('button', { name: '@박예시', exact: true })).toHaveCount(0);
});
