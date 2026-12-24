import { expect, test, type Page } from '@playwright/test';
import { prepareWorkspaceLoading, WorkspaceLoadingFixture } from '../shell/workspace-loading-fixture';

type ArchivedChannel = { id: string; name: string; isPrivate: boolean; archivedByName: string; archivedAt: string };
type Requirement = { kind: 'sign-in' | 'secret'; fields: { name: string; label: string; isSecret: boolean }[] };

const event: ArchivedChannel = { id: 'channel-event', name: '봄-행사-준비', isPrivate: false, archivedByName: '박예시', archivedAt: '2026-09-03T03:00:00Z' };
const move: ArchivedChannel = { id: 'channel-move', name: '사무실-이전', isPrivate: true, archivedByName: '이샘플', archivedAt: '2026-08-18T03:00:00Z' };
const messengerKey: Requirement = { kind: 'secret', fields: [{ name: 'secret', label: '메신저 열쇠', isSecret: true }] };

class MessengerFixture extends WorkspaceLoadingFixture {
	archivedChannels: ArchivedChannel[] = [];
	requirement: Requirement = { kind: 'sign-in', fields: [] };
	readonly answers: unknown[] = [];

	tool(name: string, input: Record<string, unknown>): unknown {
		if (name === 'conversation_block_list') return { blockedMembers: [] };
		return super.tool(name, input);
	}

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.channels.archived.list') return { status: 200, body: { channels: this.archivedChannels } };
		if (capability === 'person.channel.restore' || capability === 'person.channel.archived.delete') {
			this.archivedChannels = this.archivedChannels.filter((channel) => channel.id !== body.conversationID);
			return { status: 200, body: {} };
		}
		if (capability === 'person.credential.requirement') return { status: 200, body: this.requirement };
		if (capability === 'person.credential.issue') {
			this.answers.push(body.answers);
			return { status: 200, body: { externalID: 'sample', name: '이샘플' } };
		}
		return super.host(capability, body);
	}
}

test.use({ locale: 'ko-KR' });

async function openMessenger(page: Page, fixture: MessengerFixture): Promise<void> {
	await prepareWorkspaceLoading(page, fixture);
	await page.goto('/example-co/settings/messenger/');
}

function blockNamed(page: Page, name: string) {
	return page.getByRole('region', { name, exact: true });
}

test('an archived channel leaves the list once it is restored or deleted for good', async ({ page }) => {
	const fixture = new MessengerFixture();
	fixture.archivedChannels = [event, move];
	await openMessenger(page, fixture);
	const channels = blockNamed(page, '아카이브된 채널');
	await expect(channels.getByRole('listitem').filter({ hasText: '봄-행사-준비' })).toBeVisible({ timeout: 20000 });

	await channels.getByRole('button', { name: '봄-행사-준비 채널 복원', exact: true }).click();
	await expect(page.getByText('봄-행사-준비 채널을 복원했습니다.', { exact: true })).toBeVisible();
	await expect(channels.getByRole('listitem').filter({ hasText: '봄-행사-준비' })).toHaveCount(0);

	await channels.getByRole('button', { name: '사무실-이전 채널 더보기', exact: true }).click();
	await page.getByRole('menuitem', { name: '완전히 삭제', exact: true }).click();
	const question = page.getByRole('alertdialog', { name: '사무실-이전 채널을 완전히 삭제할까요?', exact: true });
	await question.getByRole('button', { name: '완전히 삭제', exact: true }).click();
	await expect(page.getByText('사무실-이전 채널을 삭제했습니다.', { exact: true })).toBeVisible();
	await expect(channels.getByText('아카이브된 채널이 없습니다', { exact: false })).toBeVisible();
	expect(fixture.archivedChannels).toEqual([]);
});

test('a connected account keeps the fields away until the member asks to connect again', async ({ page }) => {
	const fixture = new MessengerFixture();
	fixture.requirement = messengerKey;
	await prepareWorkspaceLoading(page, fixture);
	await page.route(/\/rest\/v1\/member\?.*select=messenger(&|$)/, (route) => route.fulfill({ json: { messenger: { sample: 'sample' } } }));
	await page.goto('/example-co/settings/messenger/');
	const account = blockNamed(page, '내 메신저 계정');
	const key = account.getByLabel('메신저 열쇠', { exact: true });
	await expect(account.getByText('연결됨', { exact: true })).toBeVisible({ timeout: 20000 });
	await expect(key).toHaveCount(0);

	await account.getByRole('button', { name: '다시 연결', exact: true }).click();
	await expect(key).toBeFocused();
	await key.fill('given-up-answer');
	await account.getByRole('button', { name: '취소', exact: true }).click();
	await expect(key).toHaveCount(0);

	await account.getByRole('button', { name: '다시 연결', exact: true }).click();
	await expect(key).toHaveValue('');
	await key.fill('another-answer');
	await key.press('Enter');
	await expect(page.getByText('메신저 계정을 연결했습니다.', { exact: true })).toBeVisible();
	await expect(key).toHaveCount(0);
	await expect(account.getByText('이샘플', { exact: true })).toBeVisible();
	expect(fixture.answers).toEqual([{ secret: 'another-answer' }]);
});

test('a messenger that asks nothing connects with one button', async ({ page }) => {
	const fixture = new MessengerFixture();
	await openMessenger(page, fixture);
	const account = blockNamed(page, '내 메신저 계정');
	await expect(account.getByText('연결 안 됨', { exact: true })).toBeVisible({ timeout: 20000 });

	await account.getByRole('button', { name: '연결', exact: true }).click();

	await expect(account.getByText('이샘플', { exact: true })).toBeVisible();
	await expect(account.getByText('연결됨', { exact: true })).toBeVisible();
	await expect(account.getByRole('button', { name: '다시 연결', exact: true })).toBeVisible();
	expect(fixture.answers).toEqual([{}]);
});

test('a messenger that asks for something shows its fields and sends the answers', async ({ page }) => {
	const fixture = new MessengerFixture();
	fixture.requirement = messengerKey;
	await openMessenger(page, fixture);
	const account = blockNamed(page, '내 메신저 계정');

	await account.getByLabel('메신저 열쇠', { exact: true }).fill('sample-answer');
	await account.getByRole('button', { name: '연결', exact: true }).click();

	await expect(page.getByText('메신저 계정을 연결했습니다.', { exact: true })).toBeVisible();
	await expect(account.getByLabel('메신저 열쇠', { exact: true })).toHaveCount(0);
	expect(fixture.answers).toEqual([{ secret: 'sample-answer' }]);
});
