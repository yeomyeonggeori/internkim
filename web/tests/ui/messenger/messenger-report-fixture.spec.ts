import { expect, test, type Locator, type Page } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from '../shell/workspace-loading-fixture';

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

const readerMemberID = '10000000-0000-4000-8000-000000000001';
const parkMemberID = '30000000-0000-4000-8000-000000000002';

const conversations = [
	{ id: 'channel-1', name: '광장', kind: 'group', isPrivate: false, participantExternalIDs: ['pk-reader', 'pk-park', 'pk-agent'] }
];

const people = [
	{ externalID: 'pk-reader', name: '이샘플' },
	{ externalID: 'pk-park', name: '박예시' },
	{ externalID: 'pk-agent', name: '김인턴' }
];

const members = [
	{ id: readerMemberID, name: '이샘플', email: 'member@example.com', messenger: { buzz: 'pk-reader' }, is_admin: true },
	{ id: parkMemberID, name: '박예시', email: 'park@example.com', messenger: { buzz: 'pk-park' }, is_admin: false }
];

function postedBy(id: string, authorExternalID: string, body: string, postedAt: string) {
	return { id, conversationID: 'channel-1', authorExternalID, body, postedAt, reactions: [], attachments: [] };
}

const messages = [
	postedBy('own-1', 'pk-reader', '회의 자료 보셨어요?', '2026-10-06T01:00:00.000Z'),
	postedBy('park-1', 'pk-park', '[불쾌한 메시지 예시]', '2026-10-06T01:10:00.000Z'),
	postedBy('agent-1', 'pk-agent', '[부적절한 답변 예시]', '2026-10-06T01:20:00.000Z')
];

class ReportFixture extends WorkspaceLoadingFixture {
	readonly reports: Record<string, unknown>[] = [];

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.conversations.list') return { status: 200, body: { conversations } };
		if (capability === 'person.people.list') return { status: 200, body: { people, agentExternalID: 'pk-agent' } };
		if (capability === 'person.inbox.list') return { status: 200, body: { items: [] } };
		if (capability === 'person.messages.list') return { status: 200, body: { messages, hasMoreBefore: false } };
		return super.host(capability, body);
	}

	tool(name: string, input: Record<string, unknown>): unknown {
		if (name === 'conversation_report_add') {
			this.reports.push(input);
			return { reportID: `report-${this.reports.length}` };
		}
		if (name === 'conversation_block_list') return { blockedMembers: [] };
		return super.tool(name, input);
	}
}

async function openChannel(page: Page, fixture = new ReportFixture()): Promise<ReportFixture> {
	await page.setViewportSize({ width: 1280, height: 900 });
	await prepareWorkspaceLoading(page, fixture);
	await page.route('http://127.0.0.1:56801/rest/v1/member?**', async (route) => {
		if (route.request().url().includes('user_id=eq.')) return route.fallback();
		await route.fulfill({ json: members });
	});
	await page.goto('/messenger/?channel=channel-1');
	return fixture;
}

test('a colleague\'s message is reported with the chosen reason and the explanation', async ({ page }) => {
	const fixture = await openChannel(page);

	await page.getByText('[불쾌한 메시지 예시]').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '신고하기', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: '메시지 신고하기' });
	await expect(dialog).toBeVisible();
	await expect(dialog.getByText('박예시: [불쾌한 메시지 예시]')).toBeVisible();
	await expect(dialog.getByRole('radio', { name: '욕설이나 괴롭힘' })).toBeChecked();
	await expect(dialog.getByText('이 메시지와 설명이 회사 관리자에게 전달됩니다.')).toBeVisible();

	await dialog.getByRole('radio', { name: '위험하거나 불법인 내용' }).click();
	await dialog.getByLabel('설명 (선택)').fill('업무와 상관없는 위협입니다');
	await dialog.getByRole('button', { name: '신고하기' }).click();

	await expect.poll(() => fixture.reports).toHaveLength(1);
	expect(fixture.reports[0]).toEqual({
		reportedKind: 'message',
		conversationID: 'channel-1',
		messageID: 'park-1',
		reason: 'dangerous',
		comment: '업무와 상관없는 위협입니다'
	});
	await expect(page.getByText('신고했습니다.')).toBeVisible();
	await expect(dialog).toHaveCount(0);
});

test('an AI answer is reported as the agent\'s, naming no member', async ({ page }) => {
	const fixture = await openChannel(page);

	await page.getByText('[부적절한 답변 예시]').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '신고하기', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'AI 답변 신고하기' });
	await dialog.getByRole('button', { name: '신고하기' }).click();

	await expect.poll(() => fixture.reports).toHaveLength(1);
	expect(fixture.reports[0]).toEqual({
		reportedKind: 'agent',
		conversationID: 'channel-1',
		messageID: 'agent-1',
		reason: 'abuse'
	});
	await expect(page.getByText('신고했습니다.')).toBeVisible();
});

test('one\'s own message offers no report', async ({ page }) => {
	await openChannel(page);

	await page.getByText('회의 자료 보셨어요?').click({ button: 'right' });
	await expect(page.getByRole('menuitem', { name: '내용 복사', exact: true })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: '신고하기', exact: true })).toHaveCount(0);
});

test('a report on its way cannot be closed, and the dialog closes once it arrives', async ({ page }) => {
	const fixture = new ReportFixture();
	fixture.hold('conversation_report_add');
	await openChannel(page, fixture);

	await page.getByText('[불쾌한 메시지 예시]').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '신고하기', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: '메시지 신고하기' });
	await dialog.getByRole('button', { name: '신고하기' }).click();
	await expect(dialog.getByRole('button', { name: '취소' })).toBeDisabled();
	await page.keyboard.press('Escape');
	await expect(dialog).toBeVisible();

	fixture.release('conversation_report_add');

	await expect(page.getByText('신고했습니다.')).toBeVisible();
	await expect(dialog).toHaveCount(0);
	expect(fixture.reports).toHaveLength(1);
});

async function reportParkAndBeRefused(page: Page, status: number, errorCode: string): Promise<Locator> {
	await page.route('**/api/v1/tools/conversation_report_add/invoke', (route) =>
		route.fulfill({ status, json: { error: 'refused by the fixture', errorCode } })
	);
	await page.getByText('[불쾌한 메시지 예시]').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '신고하기', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: '메시지 신고하기' });
	await dialog.getByRole('button', { name: '신고하기' }).click();
	return dialog;
}

test('a message that can no longer be reported says so and closes the dialog', async ({ page }) => {
	const fixture = await openChannel(page);

	const dialog = await reportParkAndBeRefused(page, 404, 'reported_message_not_found');

	await expect(page.getByText('이 메시지는 신고할 수 없습니다.')).toBeVisible();
	await expect(dialog).toHaveCount(0);
	expect(fixture.reports).toEqual([]);
});

test('a company computer that did not answer leaves the dialog open to try again', async ({ page }) => {
	const fixture = await openChannel(page);

	const dialog = await reportParkAndBeRefused(page, 503, 'reported_message_unreachable');

	await expect(page.getByText('회사 컴퓨터에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.')).toBeVisible();
	await expect(dialog).toBeVisible();
	await expect(dialog.getByRole('button', { name: '신고하기' })).toBeEnabled();
	expect(fixture.reports).toEqual([]);
});
