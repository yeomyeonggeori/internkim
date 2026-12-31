import { expect, test, type Page, type Route } from '@playwright/test';
import { AttendanceLoadingFixture, openAttendanceView } from './attendance-loading-fixture';
import { everyScreen } from '../support/screen-widths';

const phase = process.env.LOADING_EVIDENCE_PHASE || 'after';
const screenshots = process.env.LOADING_EVIDENCE_DIR;
const selectedCaptureScenes = process.env.LOADING_EVIDENCE_SCENES?.split(',');
async function capture(page: Page, scene: string, width: number): Promise<void> {
	await page.evaluate(async () => {
		await document.fonts.ready;
		(document.activeElement as HTMLElement | null)?.blur();
		await Promise.all(document.getAnimations().filter(animation => animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation => animation.finished.catch(() => {})));
		let element: HTMLElement | null = document.querySelector('[data-testid="attendance-team-dashboard"]');
		while (element) { element.scrollTop = 0; element = element.parentElement; }
		window.scrollTo(0, 0);
		await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
	});
	if (screenshots && (!selectedCaptureScenes || selectedCaptureScenes.includes(scene))) await page.screenshot({ animations: 'allow', caret: 'initial', path: `${screenshots}/attendance-${scene}-${width}-${phase}.png` });
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}
test.use({ locale: 'ko-KR' });

for (const width of everyScreen) {
	test(`attendance loading scenes retain geometry at ${width}px`, async ({ page }) => {
		test.setTimeout(90_000);
		await page.setViewportSize({ width, height: 900 });
		const fixture = new AttendanceLoadingFixture();
		fixture.current.block(); fixture.teams.block(); fixture.members.block(); fixture.progress.block(); fixture.month.block();
		await fixture.install(page);
		await page.goto('/example-co/attendance');
		const ownStrip = page.getByTestId('attendance-own-strip');
		const companySummary = page.getByTestId('attendance-company-summary').filter({ visible: true });
		await expect(ownStrip).toHaveAttribute('aria-busy', 'true');
		await expect(companySummary).toContainText('근무 중');
		const initialCard = await ownStrip.boundingBox();
		const initialMetric = await companySummary.boundingBox();
		await capture(page, 'initial', width);
		fixture.current.release();
		await expect(ownStrip).toHaveAttribute('aria-busy', 'false');
		await expect.poll(() => fixture.teams.reads).toBeGreaterThan(0);
		await expect(companySummary).toHaveAttribute('aria-busy', 'true');
		await capture(page, 'teams-pending', width);
		fixture.teams.release();
		await expect(page.getByTestId('attendance-team-card')).toHaveCount(6);
		const ownCard = await ownStrip.boundingBox();
		const metric = await companySummary.boundingBox();
		if (!initialCard || !initialMetric || !ownCard || !metric) throw new Error('Attendance card geometry was not measurable');
		expect(Math.abs(initialCard.y - ownCard.y)).toBeLessThanOrEqual(1);
		expect(Math.abs(initialCard.height - ownCard.height)).toBeLessThanOrEqual(2);
		expect(Math.abs(initialMetric.height - metric.height)).toBeLessThanOrEqual(2);
		await capture(page, 'teams-loaded', width);
		await page.getByTestId('attendance-team-card').first().getByRole('button', { name: /모두 보기/ }).click();
		await expect.poll(() => fixture.members.reads).toBeGreaterThan(0);
		await expect(page.getByTestId('team-employee-page').getByTestId('attendance-pending')).toBeVisible();
		await capture(page, 'members-pending', width);
		fixture.members.release();
		await expect(page.getByTestId('team-employee-page').getByTestId('attendance-pending')).toHaveCount(0);
		await expect.poll(() => fixture.progress.reads).toBeGreaterThan(0);
		if (phase !== 'before') {
			await expect(page.getByTestId('employee-today-progress-loading')).toHaveCount(8);
			await expect(page.getByTestId('team-employee-page').getByTestId('employee-today-progress')).toHaveCount(0);
		}
		await capture(page, 'progress-pending', width);
		fixture.progress.release();
		await expect(page.getByTestId('team-employee-page').getByTestId('employee-today-progress')).toHaveCount(8);
		await capture(page, 'members-loaded', width);
		await page.getByTestId('team-employee-page').getByRole('button').first().click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await expect.poll(() => fixture.month.reads).toBeGreaterThan(0);
		await capture(page, 'month-pending', width);
		const monthPending = page.getByRole('dialog').getByTestId('attendance-pending');
		await expect(monthPending).toBeVisible();
		const pendingMonth = await page.getByTestId('team-status-grid').boundingBox();
		fixture.month.release();
		await expect(monthPending).toHaveCount(0);
		const readyMonth = await page.getByTestId('team-status-grid').boundingBox();
		if (!pendingMonth || !readyMonth) throw new Error('Monthly card geometry was not measurable');
		expect(Math.abs(pendingMonth.y - readyMonth.y)).toBeLessThanOrEqual(1);
		await capture(page, 'month-loaded', width);
	});
}

test('attendance error is terminal and retry can show content', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	const fixture = new AttendanceLoadingFixture();
	fixture.current.fail = true;
	await fixture.install(page);
	await page.goto('/example-co/attendance');
	await expect(page.locator('[data-slot="notice"]').first()).toBeVisible();
	await expect(page.getByTestId('attendance-pending')).toHaveCount(0);
	await capture(page, 'initial-error', 1280);
	fixture.current.fail = false;
	await page.getByRole('button', { name: '새로고침', exact: true }).last().click();
	await expect(page.getByTestId('attendance-team-card')).toHaveCount(6);
});

test('successful team response without optional metrics stops its loading placeholders', async ({ page }) => {
	const fixture = new AttendanceLoadingFixture();
	fixture.includeCompanySummary = false;
	await fixture.install(page);
	await page.goto('/example-co/attendance');
	await expect(page.getByTestId('attendance-team-card')).toHaveCount(6);
	await expect(page.getByTestId('attendance-pending')).toHaveCount(0);
	await expect(page.getByTestId('attendance-company-summary')).toHaveCount(0);
});

for (const width of everyScreen) {
	for (const scene of [
		{ name: 'leave-history', label: '내 휴가', testId: 'leave-history-view', admin: false },
		{ name: 'approvals', label: '휴가 승인', testId: 'leave-approval-view', admin: true },
		{ name: 'leave-management', label: '휴가 관리', testId: 'leave-management-view', admin: true },
		{ name: 'changes', label: '수정 내역', testId: 'hand-written-view', admin: true }
	]) {
		test(`attendance ${scene.name} pending and ready at ${width}px`, async ({ page }) => {
			await page.setViewportSize({ width, height: 900 });
			const fixture = new AttendanceLoadingFixture();
			const gate = { changes: fixture.changes, 'leave-management': fixture.balance }[scene.name] ?? fixture.leave;
			gate.block();
			await fixture.install(page);
			await page.goto('/example-co/attendance');
			await expect(page.getByTestId('attendance-team-card')).toHaveCount(6);
			await openAttendanceView(page, scene, width);
			await expect.poll(() => gate.reads).toBeGreaterThan(0);
			if (phase !== 'before') await expect(page.locator('[data-slot="skeleton"]').filter({ visible: true }).first()).toBeVisible();
			if (phase !== 'before' && scene.name === 'leave-history') {
				for (const target of [page.getByTestId(scene.testId), page.getByTestId(scene.testId).getByRole('button', { name: '휴가 신청', exact: true })]) {
					const box = await target.boundingBox();
					expect(box).not.toBeNull();
					expect(box!.x + box!.width).toBeLessThanOrEqual(width);
				}
			}
			await capture(page, `${scene.name}-pending`, width);
			gate.release();
			await expect(page.locator('[data-slot="skeleton"]:visible')).toHaveCount(0);
			await capture(page, `${scene.name}-loaded`, width);
		});
	}
}

class ApprovedLeaveFixture extends AttendanceLoadingFixture {
	override async answer(route: Route): Promise<void> {
		const tool = new URL(route.request().url()).pathname.split('/').at(-2);
		if (tool !== 'leave_list') return super.answer(route);
		const leave = [{ leaveID: 'sample-approved-leave', personID: this.identity.memberID, person: '이샘플', kindID: 'unpaid', kind: '무급휴가', days: 1, status: 'approved', isPaid: false, isDeducted: false, startDate: '2026-10-15', endDate: '2026-10-15', startsAt: '2026-10-15T00:00:00+09:00', endsAt: '2026-10-16T00:00:00+09:00', note: '개인 일정' }];
		await route.fulfill({ json: { result: { count: leave.length, leave, registeredKinds: ['annual', 'unpaid'] } } });
	}
}

test('an approved leave is changed only once its leave types have arrived', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	const fixture = new ApprovedLeaveFixture();
	fixture.balance.block();
	await fixture.install(page);
	await page.goto('/example-co/attendance');
	await expect(page.getByTestId('attendance-team-card')).toHaveCount(6);
	await openAttendanceView(page, { label: '내 휴가', admin: false }, 1280);
	const row = page.getByTestId('leave-history-row').first();
	await expect(row).toContainText('무급휴가');
	const change = row.getByRole('button', { name: '변경', exact: true });
	await expect(change).toBeDisabled();
	fixture.balance.release();
	await change.click();
	await expect(page.getByTestId('leave-change-dialog').locator('[data-slot="select-trigger"]').first()).toContainText('무급휴가');
});
