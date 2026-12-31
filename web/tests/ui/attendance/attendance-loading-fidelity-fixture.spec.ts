import { expect, test, type Page, type Route } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { AttendanceLoadingFixture, openAttendanceView } from './attendance-loading-fixture';
import { desktopWidth, everyScreen } from '../support/screen-widths';

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });
const folder = process.env.LOADING_EVIDENCE_DIR;

class AttendanceFidelityFixture extends AttendanceLoadingFixture {
	async answer(route: Route): Promise<void> {
		const tool = new URL(route.request().url()).pathname.split('/').at(-2);
		const input = route.request().postDataJSON().input;
		if (tool !== 'leave_list' || input.scope === 'all') return super.answer(route);
		await this.leave.wait();
		const leave = Array.from({ length: 3 }, (_, index) => ({ leaveID: `sample-own-leave-${index}`, personID: this.identity.memberID, person: '이샘플', kindID: 'annual', kind: '연차', days: 1, status: 'requested', isPaid: true, isDeducted: true, startDate: `2026-10-${15 + index}`, endDate: `2026-10-${15 + index}`, startsAt: `2026-10-${15 + index}T00:00:00+09:00`, endsAt: `2026-10-${16 + index}T00:00:00+09:00`, note: '개인 일정' }));
		await route.fulfill({ json: { result: { count: leave.length, leave, registeredKinds: ['annual'] } } });
	}
}

async function capture(page: Page, scene: string, width: number, state: string, geometry: unknown) {
	await page.evaluate(async () => {
		await document.fonts.ready;
		(document.activeElement as HTMLElement | null)?.blur();
		await Promise.all(document.getAnimations().filter(animation => animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation => animation.finished.catch(() => {})));
		window.scrollTo(0, 0);
		await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
	});
	expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
	if (!folder) return;
	await mkdir(folder, { recursive: true });
	const path = `${folder}/attendance-${scene}-${width}-${state}`;
	await page.screenshot({ path: `${path}.png`, animations: 'allow', caret: 'initial' });
	await writeFile(`${path}.json`, JSON.stringify({ viewport: page.viewportSize(), fixture: 'three short personal requests; three approval requests; three corrections; eight employees', geometry }, null, 2));
}

for (const width of everyScreen) {
	for (const scene of [
		{ name: 'approvals', label: '휴가 승인', panel: 'leave-approval-view', list: ':scope', row: '[data-testid^="leave-approval-request-"]', admin: true },
		{ name: 'leave-history', label: '내 휴가', panel: 'leave-history-view', list: '[data-testid="leave-history"]', row: '[data-testid="leave-history-row"]', admin: false },
		{ name: 'changes', label: '수정 내역', panel: 'hand-written-view', list: '[data-slot="card-content"]', row: '[data-testid="hand-written-row"]', admin: true },
		{ name: 'leave-employees', label: '휴가 관리', panel: 'leave-management-view', list: '[data-slot="card-content"]', row: '[data-testid="leave-management-employee-row"]', admin: true }
	]) {
		test(`attendance ${scene.name} waits where its first row will be at ${width}px`, async ({ page }) => {
			await page.setViewportSize({ width, height: 900 });
			const fixture = new AttendanceFidelityFixture();
			const gate = { changes: fixture.changes, 'leave-employees': fixture.balance }[scene.name] ?? fixture.leave;
			gate.block();
			await fixture.install(page);
			await page.goto('/example-co/attendance');
			await expect(page.getByTestId('attendance-team-card')).toHaveCount(6);
			await openAttendanceView(page, scene, width);
			const panel = page.getByTestId(scene.panel);
			const list = panel.locator(scene.list).first();
			const placeholder = list.locator('[data-slot="skeleton"]:visible').first();
			await expect(placeholder).toBeVisible();
			await expect.poll(() => gate.reads).toBeGreaterThan(0);
			const pending = await placeholder.boundingBox();
			const selectionPrompt = panel.getByText('직원을 선택해 휴가 상세 내역을 확인하세요.', { exact: true });
			const checksUnselectedDetail = scene.name === 'leave-employees' && width === desktopWidth;
			const pendingPrompt = checksUnselectedDetail ? await selectionPrompt.boundingBox() : null;
			await capture(page, scene.name, width, 'loading', pending);
			gate.release();
			await expect(list.locator('[data-slot="skeleton"]')).toHaveCount(0);
			const row = await panel.locator(`${scene.row}:visible`).first().boundingBox();
			await capture(page, scene.name, width, 'loaded', row);
			if (!pending || !row) throw new Error(`${scene.name} was not measurable`);
			expect(pending.x).toBeGreaterThanOrEqual(row.x - 1);
			expect(pending.x + pending.width).toBeLessThanOrEqual(row.x + row.width + 1);
			expect(pending.y).toBeGreaterThanOrEqual(row.y - 1);
			expect(pending.y + pending.height).toBeLessThanOrEqual(row.y + row.height + 1);
			if (checksUnselectedDetail) {
				expect(await selectionPrompt.boundingBox()).toEqual(pendingPrompt);
				await panel.locator(`${scene.row}:visible`).first().getByRole('button').click();
				await expect(selectionPrompt).toHaveCount(0);
				await expect(panel.getByTestId('leave-management-employee-detail-header')).toBeVisible();
				await expect(panel.locator('[data-slot="skeleton"]')).toHaveCount(0);
			}
		});
	}
}
