import { expect, test, type Page, type Route } from '@playwright/test';
import { answerThatTheMemberConsented } from '../support/member-consent';
import { phoneWidth } from '../support/screen-widths';

const memberID = '10000000-0000-4000-8000-000000000001';
const companyID = '20000000-0000-4000-8000-000000000001';
const reporterID = '10000000-0000-4000-8000-000000000002';
const reportedID = '10000000-0000-4000-8000-000000000003';
const email = 'member@example.com';

test.use({ locale: 'ko-KR' });

type ToolCall = { tool: string; input: Record<string, unknown> };
type Refusal = { errorCode: string; status: number };

const reporter = { memberID: reporterID, name: '최견본' };
const reported = { memberID: reportedID, name: '박예시' };
const administrator = { memberID, name: '이샘플' };

const messageReport = {
	id: 'report-message',
	reportedKind: 'message',
	reason: 'abuse',
	comment: '어제부터 계속 이런 말을 합니다.',
	messageText: '신고된 메시지 예시',
	conversationID: 'conversation-message',
	messageID: 'message-1',
	reportedAt: '2026-12-17T05:20:00.000Z',
	reporter,
	reported,
	resolution: null,
	resolvedAt: null,
	resolvedBy: null
};

const agentReport = {
	...messageReport,
	id: 'report-agent',
	reportedKind: 'agent',
	reason: 'dangerous',
	comment: null,
	messageText: '신고된 AI 답변 예시',
	conversationID: 'conversation-agent',
	messageID: 'message-2',
	reported: null
};

const memberReport = {
	...messageReport,
	id: 'report-member',
	reportedKind: 'member',
	comment: '퇴근 후에도 계속 연락합니다.',
	messageText: null,
	conversationID: 'conversation-member',
	messageID: null
};

const resolvedReports = [
	{ ...messageReport, id: 'resolved-message', reason: 'sexual', comment: null, resolution: 'removed', resolvedAt: '2026-12-10T01:00:00.000Z', resolvedBy: administrator },
	{ ...memberReport, id: 'resolved-member', comment: null, resolution: 'dismissed', resolvedAt: '2026-12-08T01:00:00.000Z', resolvedBy: administrator },
	{ ...agentReport, id: 'resolved-agent', reason: 'other', resolution: 'dismissed', resolvedAt: '2026-12-03T01:00:00.000Z', resolvedBy: administrator }
];

async function signIn(page: Page, isAdmin: boolean): Promise<void> {
	await page.addInitScript(({ memberID, email }) => {
		const issuedAt = Math.floor(Date.now() / 1000);
		const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
		localStorage.setItem('sb-127-auth-token', JSON.stringify({ access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: memberID, iat: issuedAt, exp: issuedAt + 3600 })}.fixture`, refresh_token: 'nonfunctional-fixture-refresh', token_type: 'bearer', expires_in: 3600, expires_at: issuedAt + 3600, user: { id: memberID, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } }));
	}, { memberID, email });
	await page.route('http://127.0.0.1:56801/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/auth/v1/user') return route.fulfill({ json: { id: memberID, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });
		if (url.pathname !== '/rest/v1/member') return route.fulfill({ json: [] });
		const signedIn = { id: memberID, company_id: companyID, is_admin: isAdmin, name: '이샘플', company: { slug: 'example-co', locale: 'ko' } };
		const asksForOneRow = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
		await route.fulfill({ json: asksForOneRow ? signedIn : [signedIn] });
	});
	await page.route('**/api/member/me', (route) => route.fulfill({ json: { member: { memberID } } }));
	await page.route('**/auth/session**', (route) => route.fulfill({ json: { authenticated: true, email, isAdmin } }));
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
}

async function answerReportTools(
	page: Page,
	calls: ToolCall[],
	refusals: Map<string, Refusal> = new Map(),
	decisionsArrive: Promise<void> = Promise.resolve(),
	pendingReports: object[] = [messageReport, agentReport, memberReport]
): Promise<void> {
	await page.route('**/api/v1/tools/*/invoke', async (route: Route) => {
		const tool = new URL(route.request().url()).pathname.split('/').at(-2) ?? '';
		const { input }: { input: Record<string, unknown> } = route.request().postDataJSON();
		calls.push({ tool, input });
		if (tool === 'conversation_report_list') {
			const reports = input.status === 'resolved' ? resolvedReports : pendingReports;
			return route.fulfill({ json: { result: { reports, totalCount: reports.length } } });
		}
		if (tool === 'conversation_report_update') {
			await decisionsArrive;
			const refusal = refusals.get(String(input.reportID));
			if (refusal) return route.fulfill({ status: refusal.status, json: { error: 'refused by the fixture', errorCode: refusal.errorCode } });
			return route.fulfill({ json: { result: { reportID: input.reportID, resolution: input.resolution } } });
		}
		return route.fulfill({ status: 503, json: { error: `no fixture answers ${tool}` } });
	});
	await answerThatTheMemberConsented(page);
}

function settingsMenu(page: Page) {
	return page.getByRole('navigation', { name: '설정', exact: true });
}

function reportList(page: Page, name: string) {
	return page.getByRole('main').getByRole('region', { name, exact: true });
}

function reportRow(page: Page, text: string) {
	return page.getByRole('main').getByRole('listitem').filter({ hasText: text });
}

function updatesOf(calls: ToolCall[]): Record<string, unknown>[] {
	return calls.filter((call) => call.tool === 'conversation_report_update').map((call) => call.input);
}

test('an administrator sees the reports section with the pending count', async ({ page }) => {
	await signIn(page, true);
	await answerReportTools(page, []);
	await page.goto('/example-co/settings/profile/');

	const reportsEntry = settingsMenu(page).getByRole('listitem').filter({ has: page.getByRole('link', { name: '신고', exact: true }) });
	await expect(reportsEntry).toBeVisible({ timeout: 20000 });
	await expect(reportsEntry.locator('[data-slot="unread-badge"]')).toHaveText('처리 전 신고 3');
});

test('a member does not see the reports section and never reads the reports', async ({ page }) => {
	const calls: ToolCall[] = [];
	await signIn(page, false);
	await answerReportTools(page, calls);
	await page.goto('/example-co/settings/profile/');

	await expect(settingsMenu(page).getByRole('link', { name: '호스트', exact: true })).toBeVisible({ timeout: 20000 });
	await expect(settingsMenu(page).getByRole('link', { name: '신고', exact: true })).toHaveCount(0);
	expect(calls.filter((call) => call.tool === 'conversation_report_list')).toEqual([]);
});

test('the pending list shows a message, an AI answer and a person with the actions each takes', async ({ page }) => {
	await signIn(page, true);
	await answerReportTools(page, []);
	await page.goto('/example-co/settings/reports/');

	await expect(page.getByRole('tab', { name: '처리 전 3' })).toBeVisible({ timeout: 20000 });
	await expect(reportList(page, '처리할 신고').getByRole('listitem')).toHaveCount(3);
	const message = reportRow(page, '“신고된 메시지 예시”');
	await expect(message.locator('[data-slot="badge"]')).toHaveText('메시지');
	await expect(message).toContainText('욕설이나 괴롭힘');
	await expect(message).toContainText('신고한 사람의 설명: 어제부터 계속 이런 말을 합니다.');
	await expect(message).toContainText('박예시가 보냄');
	await expect(message).toContainText('최견본이 신고');
	await expect(message).toContainText('2026. 12. 17.');
	await expect(message.getByRole('button')).toHaveText(['문제없음', '지우기']);
	await expect(message.getByRole('button', { name: '지우기 (박예시, 메시지 신고)', exact: true })).toBeVisible();

	const agentAnswer = reportRow(page, '신고된 AI 답변 예시');
	await expect(agentAnswer.locator('[data-slot="badge"]')).toHaveText('AI 답변');
	await expect(agentAnswer).toContainText('위험하거나 불법인 내용');
	await expect(agentAnswer).toContainText('최견본이 신고');
	await expect(agentAnswer.getByRole('button')).toHaveText(['문제없음', '지우기']);
	await expect(agentAnswer.getByRole('button', { name: '지우기 (김인턴, AI 답변 신고)', exact: true })).toBeVisible();

	const person = reportRow(page, '1:1 대화 상대를 신고했습니다');
	await expect(person.locator('[data-slot="badge"]')).toHaveText('사람');
	await expect(person).toContainText('박예시를 신고');
	await expect(person.getByRole('button')).toHaveText(['확인함']);
	await expect(person.getByRole('button', { name: '확인함 (박예시, 사람 신고)', exact: true })).toBeVisible();
});

test('two reports decided at once both wait for their answers', async ({ page }) => {
	const calls: ToolCall[] = [];
	let answerDecisions: () => void = () => undefined;
	const decisionsArrive = new Promise<void>((resolve) => {
		answerDecisions = resolve;
	});
	await signIn(page, true);
	await answerReportTools(page, calls, new Map(), decisionsArrive);
	await page.goto('/example-co/settings/reports/');

	await reportRow(page, '신고된 AI 답변 예시').getByRole('button', { name: '문제없음' }).click();
	await reportRow(page, '1:1 대화 상대를 신고했습니다').getByRole('button', { name: '확인함' }).click();

	await expect.poll(() => updatesOf(calls)).toHaveLength(2);
	await expect(reportRow(page, '신고된 AI 답변 예시').getByRole('button', { name: '문제없음' })).toBeDisabled();
	await expect(reportRow(page, '1:1 대화 상대를 신고했습니다').getByRole('button', { name: '확인함' })).toBeDisabled();
	await expect(reportRow(page, '신고된 메시지 예시').getByRole('button', { name: '문제없음' })).toBeEnabled();

	answerDecisions();

	await expect(reportRow(page, '신고된 AI 답변 예시')).toHaveCount(0);
	await expect(reportRow(page, '1:1 대화 상대를 신고했습니다')).toHaveCount(0);
	await expect(page.getByRole('tab', { name: '처리 전 1' })).toBeVisible();
});

test('on a phone each report is a row whose actions name the report', async ({ page }) => {
	const calls: ToolCall[] = [];
	await page.setViewportSize({ width: phoneWidth, height: 844 });
	await signIn(page, true);
	await answerReportTools(page, calls);
	await page.goto('/example-co/settings/reports/');

	await expect(page.getByRole('tab', { name: '처리 전 3' })).toBeVisible({ timeout: 20000 });
	const message = reportRow(page, '신고된 메시지 예시');
	await expect(message).toContainText('욕설이나 괴롭힘');
	await expect(message).toContainText('최견본이 신고');
	await message.getByRole('button', { name: '문제없음 (박예시, 메시지 신고)', exact: true }).click();

	await expect.poll(() => updatesOf(calls)).toEqual([{ reportID: 'report-message', resolution: 'dismissed' }]);
	await expect(page.getByText('신고된 메시지 예시')).toHaveCount(0);
});

test('marking a report as fine dismisses it and lowers the count', async ({ page }) => {
	const calls: ToolCall[] = [];
	await signIn(page, true);
	await answerReportTools(page, calls);
	await page.goto('/example-co/settings/reports/');

	await reportRow(page, '신고된 AI 답변 예시').getByRole('button', { name: '문제없음' }).click();

	await expect.poll(() => updatesOf(calls)).toEqual([{ reportID: 'report-agent', resolution: 'dismissed' }]);
	await expect(reportRow(page, '신고된 AI 답변 예시')).toHaveCount(0);
	await expect(page.getByRole('tab', { name: '처리 전 2' })).toBeVisible();
	await expect(settingsMenu(page).locator('[data-slot="unread-badge"]')).toHaveText('처리 전 신고 2');
});

test('removing a reported message asks first and then sends removed', async ({ page }) => {
	const calls: ToolCall[] = [];
	await signIn(page, true);
	await answerReportTools(page, calls);
	await page.goto('/example-co/settings/reports/');

	await reportRow(page, '신고된 메시지 예시').getByRole('button', { name: '지우기' }).click();
	const confirmation = page.getByRole('alertdialog');
	await expect(confirmation).toContainText('신고된 메시지를 지울까요?');
	expect(updatesOf(calls)).toEqual([]);
	await confirmation.getByRole('button', { name: '지우기' }).click();

	await expect.poll(() => updatesOf(calls)).toEqual([{ reportID: 'report-message', resolution: 'removed' }]);
	await expect(reportRow(page, '신고된 메시지 예시')).toHaveCount(0);
});

test('a message the company computer could not remove keeps its report and says why', async ({ page }) => {
	const calls: ToolCall[] = [];
	await signIn(page, true);
	await answerReportTools(page, calls, new Map([['report-message', { errorCode: 'message_not_removed', status: 502 }]]));
	await page.goto('/example-co/settings/reports/');

	await reportRow(page, '신고된 메시지 예시').getByRole('button', { name: '지우기' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: '지우기' }).click();

	await expect(page.getByText('메시지를 지우지 못했습니다. 회사 컴퓨터가 켜져 있고 최신 버전인지 확인해 주세요.')).toBeVisible();
	await expect(reportRow(page, '신고된 메시지 예시')).toBeVisible();
	await expect(page.getByRole('tab', { name: '처리 전 3' })).toBeVisible();
});

test('a message that can never be removed keeps its report and points to Fine', async ({ page }) => {
	await signIn(page, true);
	await answerReportTools(page, [], new Map([['report-message', { errorCode: 'message_cannot_be_removed', status: 409 }]]));
	await page.goto('/example-co/settings/reports/');

	await reportRow(page, '신고된 메시지 예시').getByRole('button', { name: '지우기' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: '지우기' }).click();

	await expect(
		page.getByText("이 메시지는 회사 컴퓨터에서 지울 수 없습니다. 다시 시도해도 결과는 같습니다. 신고를 닫으려면 '문제없음'을 선택하세요.")
	).toBeVisible();
	await expect(page.getByText('메시지를 지우지 못했습니다.', { exact: false })).toHaveCount(0);
	await expect(reportRow(page, '신고된 메시지 예시').getByRole('button', { name: '문제없음' })).toBeVisible();
	await expect(page.getByRole('tab', { name: '처리 전 3' })).toBeVisible();
});

test('a report another administrator is still handling says so, reads the list again and stays pending', async ({ page }) => {
	const calls: ToolCall[] = [];
	await signIn(page, true);
	await answerReportTools(page, calls, new Map([['report-message', { errorCode: 'report_not_pending', status: 409 }]]));
	await page.goto('/example-co/settings/reports/');
	await expect(reportRow(page, '신고된 메시지 예시')).toBeVisible({ timeout: 20000 });
	const pendingReadsBefore = calls.filter((call) => call.tool === 'conversation_report_list' && call.input.status === 'pending').length;

	await reportRow(page, '신고된 메시지 예시').getByRole('button', { name: '문제없음' }).click();

	await expect(page.getByText('다른 관리자가 이 신고를 처리하고 있거나 이미 처리했습니다. 목록을 새로 불러왔습니다.')).toBeVisible();
	await expect
		.poll(() => calls.filter((call) => call.tool === 'conversation_report_list' && call.input.status === 'pending').length)
		.toBeGreaterThan(pendingReadsBefore);
	await expect(reportRow(page, '신고된 메시지 예시')).toBeVisible();
	await expect(page.getByRole('tab', { name: '처리 전 3' })).toBeVisible();
});

test('a report about a person is marked as seen', async ({ page }) => {
	const calls: ToolCall[] = [];
	await signIn(page, true);
	await answerReportTools(page, calls);
	await page.goto('/example-co/settings/reports/');

	await reportRow(page, '1:1 대화 상대를 신고했습니다').getByRole('button', { name: '확인함' }).click();

	await expect.poll(() => updatesOf(calls)).toEqual([{ reportID: 'report-member', resolution: 'acknowledged' }]);
	await expect(reportRow(page, '1:1 대화 상대를 신고했습니다')).toHaveCount(0);
});

test('the handled tab shows what was done and by whom', async ({ page }) => {
	await signIn(page, true);
	await answerReportTools(page, []);
	await page.goto('/example-co/settings/reports/');

	await page.getByRole('tab', { name: '처리 완료' }).click();

	const handled = reportList(page, '처리한 신고');
	await expect(handled.getByRole('listitem')).toHaveCount(3);
	const removed = reportRow(page, '음란한 내용');
	await expect(removed).toContainText('지움');
	await expect(removed).toContainText('이샘플이 처리');
	await expect(removed).toContainText('2026. 12. 10.');
	await expect(removed.getByRole('button')).toHaveCount(0);
	await expect(reportRow(page, '1:1 대화 상대를 신고했습니다')).toContainText('확인함');
	await expect(reportRow(page, '신고된 AI 답변 예시')).toContainText('문제없음');
	await expect(handled.getByText('처리한 신고는 90일 뒤 지워집니다.')).toBeVisible();
});

test('a report about someone who has since left names them as a member who left', async ({ page }) => {
	const reportAboutAMemberWhoLeft = { ...memberReport, id: 'report-member-who-left', reported: null };
	await signIn(page, true);
	await answerReportTools(page, [], new Map(), Promise.resolve(), [reportAboutAMemberWhoLeft]);
	await page.goto('/example-co/settings/reports/');

	const person = reportRow(page, '1:1 대화 상대를 신고했습니다');
	await expect(person).toContainText('탈퇴한 구성원을 신고', { timeout: 20000 });
	await expect(person.getByRole('button', { name: '확인함 (탈퇴한 구성원, 사람 신고)', exact: true })).toBeVisible();
});

test('an empty list says there is nothing to handle and still says how long reports are kept', async ({ page }) => {
	await signIn(page, true);
	await answerReportTools(page, [], new Map(), Promise.resolve(), []);
	await page.goto('/example-co/settings/reports/');

	const pending = reportList(page, '처리할 신고');
	await expect(pending.getByText(/^처리할 신고가 없습니다\./)).toBeVisible({ timeout: 20000 });
	await expect(pending.getByRole('listitem')).toHaveCount(0);
	await expect(pending.getByText(/처리 완료한 신고는 90일 뒤 지워집니다\.$/)).toBeVisible();
});

test('reports that cannot be read say so where the list would be', async ({ page }) => {
	await signIn(page, true);
	await answerReportTools(page, []);
	await page.route('**/api/v1/tools/conversation_report_list/invoke', (route) =>
		route.fulfill({ status: 503, json: { error: 'refused by the fixture' } })
	);
	await page.goto('/example-co/settings/reports/');

	await expect(reportList(page, '처리할 신고').getByText('신고를 불러오지 못했습니다.', { exact: true })).toBeVisible({ timeout: 20000 });
});
