import { expect, test, type Page } from '@playwright/test';

type StoredPersona = { document: Record<string, unknown>; saves: number; isRefusing?: boolean };

test.use({ locale: 'ko-KR' });

async function openSettingsKeeping(page: Page, stored: StoredPersona): Promise<void> {
	await page.route('**/auth/session**', (route) => route.fulfill({ json: { authenticated: true, email: 'sample@example.com' } }));
	await page.route('**/admin/api/session', (route) =>
		route.fulfill({ json: { email: 'sample@example.com', isAdmin: false, role: 'member', isClaimed: true } })
	);
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/admin/api/workspace-settings', (route) => route.fulfill({ json: { timeZone: 'Asia/Seoul', language: 'ko' } }));
	await page.route('**/persona/api/identity', (route) => route.fulfill({ json: { schemaVersion: 1, names: ['김인턴'] } }));
	await page.route('**/persona/api/user', async (route) => {
		if (route.request().method() === 'POST') {
			if (stored.isRefusing) return route.fulfill({ status: 503, body: 'unavailable' });
			stored.saves += 1;
			stored.document = route.request().postDataJSON();
		}
		await route.fulfill({ json: stored.document });
	});
	await page.goto('/settings/my-agent/');
}

function regularReports(page: Page) {
	const block = page.getByRole('region', { name: '정기 보고', exact: true });
	return {
		morningBriefing: block.getByRole('switch', { name: '아침 브리핑', exact: true }),
		briefingTime: block.getByLabel('브리핑 받는 시간', { exact: true }),
		weeklyReport: block.getByRole('switch', { name: '주간 보고', exact: true }),
		weeklyDay: block.getByLabel('보고 받는 요일', { exact: true }),
		weeklyTime: block.getByLabel('보고 받는 시간', { exact: true })
	};
}

test('a member moves the morning briefing and the weekly report, turns the briefing off, and finds both that way after a reload', async ({ page }) => {
	const stored: StoredPersona = { document: { schemaVersion: 1, callMe: '이샘플', morningBriefing: { enabled: true, time: '08:00' } }, saves: 0 };
	await openSettingsKeeping(page, stored);
	const { morningBriefing, briefingTime, weeklyReport, weeklyDay, weeklyTime } = regularReports(page);
	await expect(briefingTime).toHaveValue('08:00');
	await expect(morningBriefing).toBeChecked();
	await expect(weeklyDay).toHaveText('금요일');
	await expect(weeklyTime).toHaveValue('12:00');
	await expect(weeklyReport).toBeChecked();

	await briefingTime.fill('');
	await briefingTime.blur();
	await expect(briefingTime).toHaveValue('08:00');
	expect(stored.saves).toBe(0);

	await briefingTime.fill('09:25');
	await expect.poll(() => stored.document.morningBriefing).toEqual({ enabled: true, time: '09:25' });
	await morningBriefing.uncheck();
	await expect.poll(() => stored.document.morningBriefing).toEqual({ enabled: false, time: '09:25' });
	await expect(briefingTime).toHaveCount(0);
	await weeklyDay.click();
	await page.getByRole('option', { name: '목요일' }).click();
	await weeklyTime.fill('17:30');
	await expect.poll(() => stored.document.weeklyReport).toEqual({ enabled: true, day: 'thursday', time: '17:30' });

	await page.reload();
	await expect(morningBriefing).not.toBeChecked();
	await expect(weeklyDay).toHaveText('목요일');
	await expect(weeklyTime).toHaveValue('17:30');
	await morningBriefing.check();
	await expect(briefingTime).toHaveValue('09:25');
});

test('what a member is writing waits for its save button while the reports are saved at once', async ({ page }) => {
	const stored: StoredPersona = { document: { schemaVersion: 1, callMe: '이샘플' }, saves: 0 };
	await openSettingsKeeping(page, stored);
	const form = page.getByRole('form', { name: '나를 대하는 방식', exact: true });
	const callMe = form.getByLabel('나를 부르는 말', { exact: true });
	const { weeklyReport } = regularReports(page);
	await expect(callMe).toHaveValue('이샘플');

	await callMe.fill('샘플 님');
	await form.getByRole('button', { name: '따뜻한', exact: true }).click();
	await weeklyReport.uncheck();
	await expect.poll(() => stored.document.weeklyReport).toEqual({ enabled: false, day: 'friday', time: '12:00' });
	expect(stored.document.callMe).toBe('이샘플');
	await expect(callMe).toHaveValue('샘플 님');

	await form.getByRole('button', { name: '저장', exact: true }).click();
	await expect(page.getByText('저장했습니다.', { exact: true })).toBeVisible();
	expect(stored.document).toMatchObject({ callMe: '샘플 님', weeklyReport: { enabled: false, day: 'friday', time: '12:00' } });

	await page.reload();
	await expect(callMe).toHaveValue('샘플 님');
	await expect(form.getByRole('button', { name: '따뜻한', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(weeklyReport).not.toBeChecked();
});

test('a report that could not be saved goes back to how it was and says so', async ({ page }) => {
	const stored: StoredPersona = { document: { schemaVersion: 1, callMe: '이샘플' }, saves: 0, isRefusing: true };
	await openSettingsKeeping(page, stored);
	const { weeklyReport, weeklyDay } = regularReports(page);
	await expect(weeklyDay).toBeEnabled();

	await weeklyReport.click();
	await expect(page.getByText('내 설정을 저장하지 못했습니다.', { exact: true })).toBeVisible();
	await expect(weeklyReport).toBeChecked();
	await expect(weeklyDay).toHaveText('금요일');
	expect(stored.saves).toBe(0);
});
