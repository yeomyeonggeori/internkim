import { expect, test, type Page } from '@playwright/test';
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

const ownMessage = {
	id: 'own-1',
	conversationID: 'channel-1',
	authorExternalID: 'pk-reader',
	body: '@박예시 회의 자료 올렸어요',
	postedAt: '2026-10-06T01:00:00.000Z',
	mentions: { externalIDs: ['pk-park'], isEveryone: false },
	reactions: [],
	attachments: []
};

class EditMentionsFixture extends WorkspaceLoadingFixture {
	readonly edits: Record<string, unknown>[] = [];

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.conversations.list') return { status: 200, body: { conversations } };
		if (capability === 'person.people.list') return { status: 200, body: { people } };
		if (capability === 'person.inbox.list') return { status: 200, body: { items: [] } };
		if (capability === 'person.messages.list') return { status: 200, body: { messages: [ownMessage], hasMoreBefore: false } };
		if (capability === 'person.message.edit') {
			this.edits.push(body);
			return { status: 200, body: {} };
		}
		return super.host(capability, body);
	}
}

async function openChannel(page: Page): Promise<EditMentionsFixture> {
	const fixture = new EditMentionsFixture();
	await page.setViewportSize({ width: 1280, height: 900 });
	await prepareWorkspaceLoading(page, fixture);
	await page.route('http://127.0.0.1:56801/rest/v1/member?**', async (route) => {
		if (route.request().url().includes('user_id=eq.')) return route.fallback();
		await route.fulfill({ json: members });
	});
	await page.goto('/messenger/?channel=channel-1');
	return fixture;
}

async function stopHoveringTheMessage(page: Page) {
	await page.mouse.move(0, 0);
}

function composerOf(page: Page) {
	return page.getByRole('combobox', { name: '메시지 보내기' });
}

async function startEditing(page: Page) {
	await page.getByText('회의 자료 올렸어요').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '수정', exact: true }).click();
	await expect(page.getByText('메시지 수정', { exact: true })).toBeVisible();
	const composer = composerOf(page);
	await expect(composer).toHaveText('@박예시 회의 자료 올렸어요');
	return composer;
}

test('an edit keeps the people the message already called on and adds the one picked while editing', async ({ page }) => {
	const fixture = await openChannel(page);
	const editor = await startEditing(page);

	await editor.press('End');
	await editor.pressSequentially(' @최');
	await stopHoveringTheMessage(page);
	await page.getByRole('option', { name: /최견본/ }).click();
	await editor.press('Enter');

	await expect.poll(() => fixture.edits).toHaveLength(1);
	expect(fixture.edits[0]).toMatchObject({
		conversationID: 'channel-1',
		messageID: 'own-1',
		body: '@박예시 회의 자료 올렸어요 @최견본',
		mentions: { externalIDs: ['pk-park', 'pk-choi'], isEveryone: false }
	});
});

test('a person whose name the edit removes is no longer called on', async ({ page }) => {
	const fixture = await openChannel(page);
	const editor = await startEditing(page);

	await editor.fill('회의 자료 올렸어요');
	await editor.press('Enter');

	await expect.poll(() => fixture.edits).toHaveLength(1);
	expect(fixture.edits[0]).toMatchObject({ mentions: { externalIDs: [], isEveryone: false } });
});

test('a person picked in the composer is highlighted there before the message is sent', async ({ page }) => {
	await openChannel(page);
	const composer = page.getByRole('combobox', { name: '메시지 보내기' });

	await composer.click();
	await composer.pressSequentially('@최');
	await page.getByRole('option', { name: /최견본/ }).click();
	await composer.pressSequentially('확인 부탁해요');

	await expect(composer.locator('[data-mention]')).toHaveText('@최견본');
});

test('the save button appears only once the text differs from the message', async ({ page }) => {
	const fixture = await openChannel(page);
	const editor = await startEditing(page);
	const save = page.getByRole('button', { name: '저장', exact: true });

	await expect(save).toHaveCount(0);
	await editor.press('End');
	await editor.pressSequentially(' 확인');
	await expect(save).toBeVisible();
	await save.click();

	await expect.poll(() => fixture.edits).toHaveLength(1);
	expect(fixture.edits[0]).toMatchObject({ messageID: 'own-1', body: '@박예시 회의 자료 올렸어요 확인' });
	await expect(page.getByText('메시지 수정', { exact: true })).toHaveCount(0);
});

test('cancelling an edit leaves the message alone and gives back the unsent draft', async ({ page }) => {
	const fixture = await openChannel(page);
	const composer = composerOf(page);
	await composer.click();
	await composer.pressSequentially('보내지 않은 글');

	const editor = await startEditing(page);
	await editor.press('End');
	await editor.pressSequentially(' 바꾸려던 말');
	await page.getByRole('button', { name: '취소', exact: true }).click();

	await expect(page.getByText('메시지 수정', { exact: true })).toHaveCount(0);
	await expect(composer).toHaveText('보내지 않은 글');
	await expect(page.locator('[data-message-id="own-1"]')).toContainText('회의 자료 올렸어요');
	await expect(page.locator('[data-message-id="own-1"]')).not.toContainText('바꾸려던 말');
	expect(fixture.edits).toEqual([]);
});

test('Escape while editing in a thread ends the edit and leaves the thread open', async ({ page }) => {
	const fixture = await openChannel(page);
	await page.getByText('회의 자료 올렸어요').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '답글', exact: true }).click();
	const thread = page.getByRole('dialog', { name: '글타래' });
	await expect(thread).toBeVisible();
	await expect(page.getByRole('menuitem')).toHaveCount(0);

	await thread.getByText('회의 자료 올렸어요').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '수정', exact: true }).click();
	await expect(thread.getByText('메시지 수정', { exact: true })).toBeVisible();
	const editor = thread.getByRole('combobox');
	await expect(editor).toHaveText('@박예시 회의 자료 올렸어요');
	await editor.press('End');
	await editor.pressSequentially(' 바꾸려던 말');
	await editor.press('Escape');

	await expect(page.getByText('메시지 수정', { exact: true })).toHaveCount(0);
	await expect(thread).toBeVisible();
	expect(fixture.edits).toEqual([]);
});

test('attaching files is not offered while a message is being edited', async ({ page }) => {
	await openChannel(page);
	await expect(page.locator('.channel-composer').getByRole('button', { name: '파일 첨부' })).not.toHaveCount(0);

	await startEditing(page);

	await expect(page.locator('.channel-composer').getByRole('button', { name: '파일 첨부' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: '대화 캡처' })).toHaveCount(0);
});

test.describe('editing on a touch keyboard', () => {
	test.use({ hasTouch: true, isMobile: true });

	test('Enter starts a new line and only the save button saves', async ({ page }) => {
		const fixture = await openChannel(page);
		const editor = await startEditing(page);
		await expect(editor).toHaveAttribute('enterkeyhint', 'enter');

		await editor.press('End');
		await editor.press('Enter');
		await editor.pressSequentially('둘째 줄');
		await expect(page.getByText('메시지 수정', { exact: true })).toBeVisible();
		expect(fixture.edits).toEqual([]);

		await page.getByRole('button', { name: '저장', exact: true }).tap();
		await expect.poll(() => fixture.edits).toHaveLength(1);
		expect(fixture.edits[0]).toMatchObject({ body: '@박예시 회의 자료 올렸어요\n둘째 줄' });
	});
});
