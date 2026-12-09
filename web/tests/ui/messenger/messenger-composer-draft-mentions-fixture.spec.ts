import { expect, test, type Locator, type Page } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from '../shell/workspace-loading-fixture';

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

const readerMemberID = '10000000-0000-4000-8000-000000000001';

const conversations = [
	{ id: 'channel-1', name: '광장', kind: 'group', isPrivate: false, participantExternalIDs: ['pk-reader', 'pk-park', 'pk-choi'] }
];

const people = [
	{ externalID: 'pk-reader', name: '이샘플' },
	{ externalID: 'pk-park', name: '박예시' },
	{ externalID: 'pk-choi', name: '최견본' }
];

const members = [
	{ id: readerMemberID, name: '이샘플', email: 'member@example.com', messenger: { buzz: 'pk-reader' }, is_admin: true },
	{ id: '30000000-0000-4000-8000-000000000002', name: '박예시', email: 'park@example.com', messenger: { buzz: 'pk-park' }, is_admin: false },
	{ id: '30000000-0000-4000-8000-000000000003', name: '최견본', email: 'choi@example.com', messenger: { buzz: 'pk-choi' }, is_admin: false }
];

class DraftMentionsFixture extends WorkspaceLoadingFixture {
	readonly sent: Record<string, unknown>[] = [];

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.conversations.list') return { status: 200, body: { conversations } };
		if (capability === 'person.people.list') return { status: 200, body: { people } };
		if (capability === 'person.inbox.list') return { status: 200, body: { items: [] } };
		if (capability === 'person.messages.list') return { status: 200, body: { messages: [], hasMoreBefore: false } };
		if (capability === 'person.message.send') return this.send(body);
		return super.host(capability, body);
	}

	send(body: Record<string, unknown>): { status: number; body: unknown } {
		this.sent.push(body);
		return {
			status: 200,
			body: {
				id: `sent-${this.sent.length}`,
				conversationID: 'channel-1',
				authorExternalID: 'pk-reader',
				body: body.body,
				postedAt: '2026-10-06T03:00:00.000Z',
				mentions: body.mentions,
				reactions: [],
				attachments: []
			}
		};
	}
}

async function openChannel(page: Page): Promise<DraftMentionsFixture> {
	const fixture = new DraftMentionsFixture();
	await page.setViewportSize({ width: 1280, height: 900 });
	await prepareWorkspaceLoading(page, fixture);
	await page.route('http://127.0.0.1:56801/rest/v1/member?**', async (route) => {
		if (route.request().url().includes('user_id=eq.')) return route.fallback();
		await route.fulfill({ json: members });
	});
	await page.goto('/messenger/?channel=channel-1');
	return fixture;
}

function composerOf(page: Page): Locator {
	return page.getByRole('combobox', { name: '메시지를 입력하세요' });
}

async function writeDraftCallingOnPark(page: Page): Promise<void> {
	const composer = composerOf(page);
	await composer.click();
	await composer.pressSequentially('@박');
	await page.getByRole('option', { name: /박예시/ }).click();
	await composer.pressSequentially('자료 확인 부탁해요');
}

test('a mention in a draft kept across a reload still calls on that person when sent', async ({ page }) => {
	const fixture = await openChannel(page);
	await writeDraftCallingOnPark(page);

	await page.reload();
	await expect(composerOf(page)).toHaveText('@박예시 자료 확인 부탁해요');
	await page.getByRole('button', { name: '보내기' }).click();

	await expect.poll(() => fixture.sent).toHaveLength(1);
	expect(fixture.sent[0]).toMatchObject({
		conversationID: 'channel-1',
		mentions: { externalIDs: ['pk-park'], isEveryone: false }
	});
});
