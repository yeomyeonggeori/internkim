import { expect, test, type Page } from '@playwright/test';

const weeklyReport = {
	id: 'weekly-report',
	version: 2,
	audience: 'person:sample',
	description: '주간 보고서를 정리할 때 적용합니다.',
	instruction: '자료를 모으고 확인한 뒤 요약합니다.',
	evidenceIDs: ['task-sample-1'],
	reason: '보고서마다 출처를 붙여 달라고 고쳐 주셨습니다.',
	verification: 'rehearsed',
	status: 'active',
	state: 'offered',
	protected: false,
	createdAt: '2026-08-01T00:00:00Z',
	updatedAt: '2026-08-20T00:00:00Z',
	trials: [
		{ taskID: 'task-sample-1', role: 'evidence', verdict: 'helped', reason: '고쳐 달라고 한 대로 보고서 끝에 확인한 출처를 붙였습니다.' },
		{ taskID: 'task-sample-2', role: 'regression', verdict: 'same', reason: '일정 요청은 두 경우 모두 같게 처리했습니다.' }
	]
};

async function mockLearningSettings(page: Page): Promise<void> {
	await page.route('**/admin/api/session', (route) => route.fulfill({ json: { email: 'operator@example.com', isAdmin: true, role: 'admin', isClaimed: true } }));
	await page.route('**/auth/session**', (route) => route.fulfill({ json: { authenticated: true, email: 'operator@example.com' } }));
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/admin/api/workspace-settings', (route) => route.fulfill({ json: { timeZone: 'Asia/Seoul', language: 'ko' } }));
	await page.route('**/persona/api/agent', (route) => route.fulfill({ json: { schemaVersion: 1 } }));
	await page.route('**/persona/api/user', (route) => route.fulfill({ json: { schemaVersion: 1, callMe: '샘플 님' } }));
	await page.route('**/persona/api/identity', (route) => route.fulfill({ json: route.request().method() === 'POST' ? route.request().postDataJSON() : { schemaVersion: 1, names: ['김인턴', 'Intern Kim', '인턴킴'], handle: 'internkim', role: '업무 보조', introduction: '검증 가능한 도움을 제공합니다.' } }));
	await page.route('**/agent-learning/api/settings', (route) => route.fulfill({ json: { enabled: false, activeLimit: 20 } }));
	await page.route('**/agent-learning/api/skills?includeRetired=true', (route) => route.fulfill({ json: { settings: { enabled: false, activeLimit: 20 }, skills: [weeklyReport, { id: 'meeting-notes', version: 1, audience: 'company', description: '회의록을 정리할 때 적용합니다.', instruction: '회의록을 날짜순으로 정리합니다.', evidenceIDs: ['evidence:1'], reason: '반복된 회의록 작업에서 확인됨', verification: 'evidence-reviewed', status: 'active', state: 'unverified', protected: false, createdAt: '2026-07-01T00:00:00Z', updatedAt: '2026-07-01T00:00:00Z' }] } }));
	await page.route('**/agent-learning/api/skills/weekly-report?includeHistory=true', (route) => route.fulfill({ json: { skills: [{ id: 'weekly-report', version: 1, audience: 'company', description: '주간 보고서를 정리할 때 적용합니다.', instruction: '초기 절차를 확인합니다.', evidenceIDs: ['evidence:1'], reason: '초기 근거', verification: 'evidence-reviewed', status: 'active', state: 'unverified', protected: false, createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z' }, weeklyReport] } }));
	await page.route('**/agent-learning/api/soul', (route) => route.request().method() === 'POST' ? route.fulfill({ json: { version: 3, document: route.request().postDataJSON().document, reason: '', createdAt: '2026-08-21T00:00:00Z', origin: 'administrator', author: 'person-sample' } }) : route.fulfill({ json: { version: 2, document: { schemaVersion: 1, values: ['사실을 확인합니다.'], boundaries: ['모르는 것을 단정하지 않습니다.'], workingStyle: ['작은 단계로 검증합니다.'], tone: { register: 'polite', traits: ['clear'] }, language: { default: 'ko' } }, reason: '업무 검증 원칙', createdAt: '2026-08-20T00:00:00Z', origin: 'reflection' } }));
	await page.route('**/agent-learning/api/soul/history', (route) => route.fulfill({ json: { history: [{ version: 1, document: { schemaVersion: 1, values: ['천천히 답합니다.'] }, reason: '초기 원칙', createdAt: '2026-08-01T00:00:00Z', origin: 'initial' }, { version: 2, document: { schemaVersion: 1, values: ['사실을 확인합니다.'] }, reason: '업무 검증 원칙', createdAt: '2026-08-20T00:00:00Z', origin: 'reflection' }] } }));
	await page.route('**/skills/api', (route) => route.fulfill({ json: { skills: [], unavailableSkills: [] } }));
	await page.route('**/api/v1/tools/**/invoke', (route) => route.fulfill({ json: { result: { categories: [], mutedConversationIDs: [], serverKey: '' } } }));
	await page.goto('/');
	const session = await page.evaluate(async () => {
		const response = await fetch('/auth/session');
		return { ok: response.ok, body: await response.json() };
	});
	expect(session.ok).toBe(true);
	expect(session.body).toMatchObject({ authenticated: true });
}

function settingsBlock(page: Page, title: string) {
	return page.getByRole('region', { name: title, exact: true });
}

async function openAdminSettings(page: Page, section: 'agent' | 'skills'): Promise<void> {
	await page.goto(`/settings/${section}/`);
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

async function dismissUnrelatedToasts(page: Page): Promise<void> {
	await page.locator('[data-sonner-toaster]').evaluateAll((elements) => elements.forEach((element) => element.remove()));
}

function principlesWrite(page: Page) {
	return page.waitForRequest((request) => request.url().includes('/agent-learning/api/soul') && request.method() === 'POST');
}

async function openPrinciplesEditor(page: Page) {
	await settingsBlock(page, '일하는 원칙').getByRole('button', { name: '일하는 원칙 편집', exact: true }).click();
	return page.getByRole('dialog', { name: '일하는 원칙 편집', exact: true });
}

test('shows what was learned, why it is used and what it was before', async ({ page }) => {
	await mockLearningSettings(page);
	await openAdminSettings(page, 'skills');
	const learning = settingsBlock(page, '스스로 배우기');
	await expect(learning.getByRole('switch', { name: '스스로 배우기' })).toBeVisible();
	await expect(learning.getByText('꺼도 이미 배운 절차는 그대로 씁니다.')).toBeVisible();
	await expect(learning.getByRole('spinbutton', { name: '배운 절차 최대 개수', exact: true })).toHaveValue('20');
	const procedures = settingsBlock(page, '배운 절차');
	await expect(procedures.getByText('1개', { exact: true })).toBeVisible();
	await expect(procedures.getByText(weeklyReport.description, { exact: true })).toBeVisible();
	await expect(procedures.getByText(`배운 이유: ${weeklyReport.reason}`)).toBeVisible();
	await procedures.getByRole('button', { name: `${weeklyReport.description} 내용과 이력`, exact: true }).click();
	const details = page.getByRole('dialog', { name: weeklyReport.description, exact: true });
	await expect(details.getByText(weeklyReport.instruction).first()).toBeVisible();
	const whyAdopted = details.getByLabel('쓰기로 한 근거');
	await expect(whyAdopted.getByText('지난 요청 2건을 다시 해 보고 나아졌습니다.')).toBeVisible();
	await expect(whyAdopted.getByText('1건 나아짐 · 나빠진 것 없음')).toBeVisible();
	await expect(whyAdopted.getByText('고쳐 달라고 한 대로 보고서 끝에 확인한 출처를 붙였습니다.')).toBeVisible();
	await expect(whyAdopted.getByRole('link', { name: '작업 기록 보기' }).first()).toHaveAttribute('href', /\/runs\/task-sample-1$/);
	const history = details.getByLabel('변경 이력');
	await expect(history.getByRole('button', { name: '버전 2 · 쓰는 중 · 보고서마다 출처를 붙여 달라고 고쳐 주셨습니다.', exact: true })).toBeVisible();
	await history.getByRole('button', { name: '버전 1 · 초기 근거', exact: true }).click();
	await expect(history.getByText('초기 절차를 확인합니다.')).toBeVisible();
	await details.screenshot({ path: test.info().outputPath('desktop-learning-details.png') });
	await details.getByRole('button', { name: '닫기', exact: true }).first().click();
	await expect(details).toBeHidden();
	await procedures.getByRole('button', { name: '쓰지 않는 절차 1개', exact: true }).click();
	await expect(procedures.getByText('다시 해 보는 확인을 거치지 않은 예전 절차라 쓰지 않습니다.')).toBeVisible();
	await expect(procedures.getByRole('button', { name: '다시 쓰기' })).toHaveCount(0);
	await dismissUnrelatedToasts(page);
	await procedures.screenshot({ path: test.info().outputPath('desktop-learning-not-in-use.png') });
	await learning.screenshot({ path: test.info().outputPath('desktop-learning.png') });
});

test('asks before it stops using a procedure, which can then be used again', async ({ page }) => {
	await mockLearningSettings(page);
	let procedure: typeof weeklyReport & { retiredAt?: string } = weeklyReport;
	await page.route('**/agent-learning/api/skills?includeRetired=true', (route) => route.fulfill({ json: { skills: [procedure] } }));
	await page.route('**/agent-learning/api/skills/retire', (route) => {
		procedure = { ...weeklyReport, status: 'retired', state: 'retired', retiredAt: '2026-08-21T00:00:00Z' };
		return route.fulfill({ json: {} });
	});
	await page.route('**/agent-learning/api/skills/restore', (route) => {
		procedure = weeklyReport;
		return route.fulfill({ json: {} });
	});
	await openAdminSettings(page, 'skills');
	const procedures = settingsBlock(page, '배운 절차');
	const confirmation = page.getByRole('alertdialog', { name: `${weeklyReport.description} 절차를 그만 쓸까요?`, exact: true });
	for (const answer of ['취소', '그만 쓰기']) {
		await procedures.getByRole('button', { name: `${weeklyReport.description} 더보기`, exact: true }).click();
		await page.getByRole('menuitem', { name: '그만 쓰기', exact: true }).click();
		await expect(procedures.getByText('1개', { exact: true })).toBeVisible();
		await confirmation.getByRole('button', { name: answer, exact: true }).click();
		await expect(confirmation).toBeHidden();
	}
	await expect(procedures.getByText('0개', { exact: true })).toBeVisible();
	await procedures.getByRole('button', { name: '쓰지 않는 절차 1개', exact: true }).click();
	await expect(procedures.getByText('2026. 8. 21.에 그만 쓰기로 했습니다.')).toBeVisible();
	await procedures.getByRole('button', { name: `${weeklyReport.description} 다시 쓰기`, exact: true }).click();
	await expect(procedures.getByText('1개', { exact: true })).toBeVisible();
	await expect(procedures.getByRole('button', { name: /쓰지 않는 절차/ })).toHaveCount(0);
});

test('shows the working principles and what the latest change was', async ({ page }) => {
	await mockLearningSettings(page);
	await openAdminSettings(page, 'agent');
	const principles = settingsBlock(page, '일하는 원칙');
	await expect(principles.getByText('사실을 확인합니다.')).toBeVisible();
	await expect(principles.getByText('해요체')).toBeVisible();
	const history = settingsBlock(page, '변경 이력');
	await expect(history.getByText('버전 2 · 김인턴이 고침', { exact: true })).toBeVisible();
	await expect(history.getByText('지금 쓰는 버전', { exact: true })).toBeVisible();
	await history.getByRole('button', { name: '이번에 바뀐 내용', exact: true }).click();
	await expect(history.getByText('+ 사실을 확인합니다.')).toBeVisible();
	await expect(history.getByText('− 천천히 답합니다.')).toBeVisible();
	await history.getByRole('button', { name: '지난 버전 1개', exact: true }).click();
	await expect(history.getByText('버전 1 · 처음 설치', { exact: true })).toBeVisible();
	await dismissUnrelatedToasts(page);
	await principles.screenshot({ path: test.info().outputPath('desktop-principles.png') });
	await history.screenshot({ path: test.info().outputPath('desktop-principles-history.png') });
});

test('keeps the learning sections readable on mobile', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await mockLearningSettings(page);
	const learningBlocks: { section: 'agent' | 'skills'; title: string; picture: string }[] = [
		{ section: 'agent', title: '일하는 원칙', picture: 'mobile-principles.png' },
		{ section: 'agent', title: '변경 이력', picture: 'mobile-principles-history.png' },
		{ section: 'skills', title: '스스로 배우기', picture: 'mobile-learning.png' },
		{ section: 'skills', title: '배운 절차', picture: 'mobile-learned-procedures.png' }
	];
	for (const { section, title, picture } of learningBlocks) {
		await openAdminSettings(page, section);
		const block = settingsBlock(page, title);
		await expect(block).toBeVisible();
		await expect(block.locator('[data-slot="skeleton"]')).toHaveCount(0);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
		await dismissUnrelatedToasts(page);
		await block.scrollIntoViewIfNeeded();
		await block.screenshot({ path: test.info().outputPath(picture) });
	}
});

test('keeps the default nicknames and saves an added one with them', async ({ page }) => {
	await mockLearningSettings(page);
	await openAdminSettings(page, 'agent');
	const identity = settingsBlock(page, '이름과 소개');
	await expect(identity.getByText('김인턴', { exact: true })).toBeVisible();
	await expect(identity.getByText('메신저에서는 @internkim')).toBeVisible();
	await expect(identity.getByRole('button', { name: 'Intern Kim 지우기' })).toHaveCount(0);
	await expect(identity.getByRole('button', { name: '저장' })).toBeDisabled();
	await identity.getByRole('button', { name: '별명 추가' }).click();
	await identity.getByRole('textbox', { name: '별명 추가' }).fill('샘플봇');
	await identity.getByRole('textbox', { name: '별명 추가' }).press('Enter');
	await expect(identity.getByRole('button', { name: '샘플봇 지우기' })).toBeVisible();
	const saved = page.waitForRequest((request) => request.url().includes('/persona/api/identity') && request.method() === 'POST');
	await identity.getByRole('button', { name: '저장' }).click();
	expect((await saved).postDataJSON().names).toEqual(['김인턴', 'Intern Kim', '인턴킴', '샘플봇']);
	await dismissUnrelatedToasts(page);
	await identity.scrollIntoViewIfNeeded();
	await identity.screenshot({ path: test.info().outputPath('desktop-identity.png') });
});

test('an administrator edits a principle and reverts the latest change', async ({ page }) => {
	await mockLearningSettings(page);
	await openAdminSettings(page, 'agent');
	const editor = await openPrinciplesEditor(page);
	await editor.getByRole('textbox', { name: '지키는 것', exact: true }).fill('확인한 사실만 말합니다.');
	const boundaries = editor.getByRole('textbox', { name: '하지 않는 것', exact: true });
	await expect(boundaries).toHaveValue('모르는 것을 단정하지 않습니다.');
	await boundaries.fill('모르는 것을 단정하지 않습니다.\n샘플 금지 사항입니다.');
	await editor.getByRole('button', { name: '말하는 방식', exact: true }).click();
	await expect(editor.getByText('확인했어요. 내일 다시 알려 드릴게요.')).toBeVisible();
	await editor.screenshot({ path: test.info().outputPath('desktop-principles-editing.png') });
	const edited = principlesWrite(page);
	await editor.getByRole('button', { name: '저장', exact: true }).click();
	const editBody = (await edited).postDataJSON();
	expect(editBody.expectedVersion).toBe(2);
	expect(editBody.document.values).toEqual(['확인한 사실만 말합니다.']);
	expect(editBody.document.boundaries).toEqual(['모르는 것을 단정하지 않습니다.', '샘플 금지 사항입니다.']);
	await expect(editor).toBeHidden();
	await settingsBlock(page, '변경 이력').getByRole('button', { name: '이 변경 되돌리기', exact: true }).click();
	const confirmation = page.getByRole('alertdialog', { name: '이 변경을 되돌릴까요?', exact: true });
	const reverted = principlesWrite(page);
	await confirmation.getByRole('button', { name: '버전 1 내용으로 되돌리기', exact: true }).click();
	const revertBody = (await reverted).postDataJSON();
	expect(revertBody.document).toEqual({ schemaVersion: 1, values: ['천천히 답합니다.'] });
	expect(revertBody.reason).toBe('버전 1 내용으로 되돌림');
});

test('a rewritten principle stays in the dialog when it could not be saved', async ({ page }) => {
	await mockLearningSettings(page);
	await page.route('**/agent-learning/api/soul', (route) => route.request().method() === 'POST' ? route.fulfill({ status: 409, json: {} }) : route.fallback());
	await openAdminSettings(page, 'agent');
	const editor = await openPrinciplesEditor(page);
	const values = editor.getByRole('textbox', { name: '지키는 것', exact: true });
	await values.fill('확인한 사실만 말합니다.');
	await page.keyboard.press('Escape');
	await editor.getByRole('button', { name: '저장', exact: true }).click();
	await expect(editor.getByText('그사이 원칙이 바뀌었습니다. 다시 불러온 내용을 보고 고쳐 주세요.')).toBeVisible();
	await expect(values).toHaveValue('확인한 사실만 말합니다.');
	await editor.getByRole('button', { name: '취소', exact: true }).click();
	await expect(editor).toBeHidden();
});
