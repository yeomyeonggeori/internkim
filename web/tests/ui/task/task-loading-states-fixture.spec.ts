import { expect, test, type Page, type Route } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { taskWeekOfDate } from '../../../src/lib/task/task-week-code';
import { everyScreen } from '../support/screen-widths';

const memberID = '10000000-0000-4000-8000-000000000001';
const companyID = '20000000-0000-4000-8000-000000000001';
const fixedDate = '2026-10-06T03:00:00Z';
const taskTitle = '확인된 샘플 업무';
const isBaseline = process.env.LOADING_EVIDENCE_PHASE === 'before';

function gate() {
	let release = () => {};
	const promise = new Promise<void>(resolve => { release = resolve; });
	return { promise, release };
}

class LoadingFixture {
	boardGate = Promise.resolve();
	periodGate = Promise.resolve();
	peopleGate = Promise.resolve();
	boardStarted = gate();
	periodStarted = gate();
	boardFailure = false;
	periodFailure = false;
	peopleFailure = false;
	taskCanUpdate = false;

	async answer(route: Route) {
		const tool = new URL(route.request().url()).pathname.split('/').at(-2);
		if (tool === 'person_list') {
			await this.peopleGate;
			if (this.peopleFailure) { await route.fulfill({ status: 503, json: { error: 'Directory read unavailable' } }); return; }
			await route.fulfill({ json: { result: { requesterID: memberID, count: 1, people: [{ personID: memberID, name: '이샘플', email: 'member@example.com', isAdmin: true, hireDate: '2026-01-01' }] } } });
			return;
		}
		if (tool === 'task_board_get' || tool === 'task_period_list') {
			const period = tool === 'task_period_list';
			(period ? this.periodStarted : this.boardStarted).release();
			await (period ? this.periodGate : this.boardGate);
			if (period ? this.periodFailure : this.boardFailure) { await route.fulfill({ status: 503, json: { error: 'Task read unavailable' } }); return; }
			await route.fulfill({ json: { result: {
				scope: 'all', count: 1,
				tasks: [{ taskID: '30000000-0000-4000-8000-000000000001', content: taskTitle, status: 'planned', size: 'M', ownerID: memberID, ownerName: '이샘플', participantIDs: [memberID], participantNames: ['이샘플'], createdAt: fixedDate, weekCode: taskWeekOfDate(new Date(fixedDate)).code, canUpdate: this.taskCanUpdate }],
				registeredLabels: { businesses: [], types: [], sizes: ['S', 'M', 'L'], statuses: ['requested', 'planned', 'in_progress', 'completed', 'paused', 'rejected', 'stopped'] }
			} } });
			return;
		}
		await route.fulfill({ status: 503, json: { error: 'Supplementary fixture has no answer for this tool' } });
	}
}

async function installFixture(page: Page, fixture: LoadingFixture) {
	expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
	await page.clock.setFixedTime(new Date(fixedDate));
	await page.addInitScript(({ memberID }) => {
		const issuedAt = Math.floor(Date.now() / 1000);
		const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
		localStorage.setItem('sb-127-auth-token', JSON.stringify({
			access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: memberID, iat: issuedAt, exp: issuedAt + 3600 })}.fixture`,
			refresh_token: 'nonfunctional-fixture-refresh', token_type: 'bearer', expires_in: 3600, expires_at: issuedAt + 3600,
			user: { id: memberID, email: 'member@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }
		}));
	}, { memberID });
	await page.route('http://127.0.0.1:56801/**', async route => {
		const pathname = new URL(route.request().url()).pathname;
		if (pathname === '/rest/v1/member') { await route.fulfill({ json: { id: memberID, company_id: companyID, is_admin: true, name: '이샘플', company: { slug: 'example-co', locale: 'ko' } } }); return; }
		if (pathname === '/auth/v1/user') { await route.fulfill({ json: { id: memberID, email: 'member@example.com' } }); return; }
		await route.fulfill({ json: [] });
	});
	await page.route('**/api/member/me', route => route.fulfill({ json: { member: { memberID } } }));
	await page.route('**/agent/api/**', route => route.fulfill({ json: {} }));
	await page.route('**/admin/api/locale', route => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/api/v1/tools/*/invoke', route => fixture.answer(route));
}

async function capture(page: Page, scene: string) {
	const directory = process.env.LOADING_EVIDENCE_DIRECTORY;
	if (!directory) return;
	await page.evaluate(async () => {
		await document.fonts.ready;
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		const animations = document.getAnimations().filter(animation => animation.playState === 'running' && animation.effect?.getComputedTiming().iterations !== Infinity);
		await Promise.all(animations.map(animation => animation.finished.catch(() => undefined)));
	});
	await page.locator('main[data-task-progress]').evaluate(element => {
		let current: Element | null = element;
		while (current) {
			current.scrollTo({ top: 0, left: current.scrollLeft, behavior: 'instant' });
			current = current.parentElement;
		}
		window.scrollTo({ top: 0, left: window.scrollX, behavior: 'instant' });
	});
	await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
	for (const name of ['보드', '표', '로드맵', '보고']) await expect(page.getByRole('tab', { name, exact: true })).toBeInViewport({ ratio: 1 });
	if (scene.startsWith('task-board-') || scene.startsWith('task-list-')) {
		const isPhone = (page.viewportSize()?.width ?? 1280) < 640;
		const weekControl = isPhone ? page.getByLabel('날짜로 주차 이동', { exact: true }) : page.getByRole('button', { name: '이전 주', exact: true });
		await expect(weekControl).toBeInViewport({ ratio: 1 });
	}
	if (!isBaseline) {
		const animatedSkeletons = await page.locator('[data-slot="skeleton"]:visible').evaluateAll(elements => elements.filter(element => getComputedStyle(element).animationName !== 'none').length);
		expect(animatedSkeletons).toBe(0);
	}
	await mkdir(directory, { recursive: true });
	const chrome = await page.locator('[data-task-results] [role="tablist"]').evaluate(element => ({ top: element.getBoundingClientRect().top, height: element.getBoundingClientRect().height, scrollTop: document.querySelector('[data-app-shell-scroll]')?.scrollTop ?? 0 }));
	await import('node:fs/promises').then(files => files.writeFile(`${directory}/${scene}-${isBaseline ? 'before' : 'after'}.geometry.json`, JSON.stringify(chrome)));
	await page.screenshot({ path: `${directory}/${scene}-${isBaseline ? 'before' : 'after'}.png`, animations: 'allow', caret: 'initial' });
	const capturedChrome = await page.locator('[data-task-results] [role="tablist"]').evaluate(element => ({ top: element.getBoundingClientRect().top, height: element.getBoundingClientRect().height, scrollTop: document.querySelector('[data-app-shell-scroll]')?.scrollTop ?? 0 }));
	await import('node:fs/promises').then(files => files.writeFile(`${directory}/${scene}-${isBaseline ? 'before' : 'after'}.captured-geometry.json`, JSON.stringify(capturedChrome)));
	expect(capturedChrome).toEqual(chrome);
}

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

for (const width of everyScreen) {
	test(`cold board and week table reserve content at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		const fixture = new LoadingFixture();
		const board = gate();
		const period = gate();
		fixture.boardGate = board.promise;
		fixture.periodGate = period.promise;
		await installFixture(page, fixture);
		await page.goto('/example-co/task');
		await fixture.boardStarted.promise;
		await expect(page.locator('[data-task-skeleton]')).toBeVisible();
		await capture(page, `task-board-${width}`);
		board.release();
		await expect(page.locator('[data-task-ready="true"]')).toBeVisible();
		await page.getByRole('tab', { name: '표', exact: true }).click();
		await fixture.periodStarted.promise;
		await expect(page.locator('[data-task-content-skeleton="list"]')).toBeVisible();
		await capture(page, `task-list-${width}`);
		period.release();
		await expect(page.getByText(taskTitle, { exact: true }).last()).toBeVisible();
		await expect(page.locator('[data-task-content-skeleton="list"]')).toHaveCount(0);
		await capture(page, `task-list-loaded-${width}`);
	});
}

for (const width of everyScreen) {
	test(`report pending geometry at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		const fixture = new LoadingFixture();
		const period = gate();
		fixture.periodGate = period.promise;
		await installFixture(page, fixture);
		await page.goto('/example-co/task');
		await expect(page.locator('[data-task-ready="true"]')).toBeVisible();
		await page.getByRole('tab', { name: '보고', exact: true }).click();
		await fixture.periodStarted.promise;
		await expect(page.locator('[data-task-content-skeleton="report"]')).toBeVisible();
		await capture(page, `task-report-${width}`);
		period.release();
		await expect(page.locator('[data-task-content-skeleton="report"]')).toHaveCount(0);
		await capture(page, `task-report-loaded-${width}`);
	});
}

test('initial task failure ends the pending skeleton', async ({ page }) => {
	const fixture = new LoadingFixture();
	fixture.boardFailure = true;
	await installFixture(page, fixture);
	await page.goto('/example-co/task');
	await expect(page.locator('main').filter({ hasText: 'Task read unavailable' }).last()).toBeVisible();
	if (!isBaseline) await expect(page.locator('[data-task-skeleton]')).toHaveCount(0);
	else await expect(page.locator('[data-task-skeleton]')).toBeVisible();
});

test('a failed table read says so rather than leaving a perpetual content skeleton', async ({ page }) => {
	const fixture = new LoadingFixture();
	fixture.periodFailure = true;
	await installFixture(page, fixture);
	await page.goto('/example-co/task');
	await expect(page.locator('[data-task-ready="true"]')).toBeVisible();
	await page.getByRole('tab', { name: '표', exact: true }).click();
	await expect(page.locator('main').filter({ hasText: 'Task read unavailable' }).last()).toBeVisible();
	await expect(page.locator('[data-task-content-skeleton="list"]')).toHaveCount(0);
	fixture.periodFailure = false;
	await page.getByRole('button', { name: '새로고침', exact: true }).click();
	await expect(page.getByText(taskTitle, { exact: true }).last()).toBeVisible();
});

test('changing the board week hides old-week tasks until that week loads', async ({ page }) => {
	test.skip(isBaseline, 'The old-week guard is asserted against implementation');
	const fixture = new LoadingFixture();
	await installFixture(page, fixture);
	await page.goto('/example-co/task');
	await expect(page.locator('[data-task-ready="true"]')).toBeVisible();
	const pending = gate();
	fixture.boardGate = pending.promise;
	fixture.boardStarted = gate();
	await page.getByRole('button', { name: '이전 주', exact: true }).click();
	await fixture.boardStarted.promise;
	await expect(page.locator('[data-task-skeleton]')).toBeVisible();
	await expect(page.locator('[data-task-board-card]').filter({ hasText: taskTitle })).toHaveCount(0);
	pending.release();
	await expect(page.locator('[data-task-skeleton]')).toHaveCount(0);
});

test('same-week refresh retains the settled task list', async ({ page }) => {
	test.skip(isBaseline, 'Settled-list refresh retention is asserted against implementation');
	const fixture = new LoadingFixture();
	await installFixture(page, fixture);
	await page.goto('/example-co/task');
	await expect(page.locator('[data-task-ready="true"]')).toBeVisible();
	await page.getByRole('tab', { name: '표', exact: true }).click();
	await expect(page.getByText(taskTitle, { exact: true }).last()).toBeVisible();
	const pending = gate();
	fixture.periodGate = pending.promise;
	fixture.periodStarted = gate();
	await page.getByRole('button', { name: '새로고침', exact: true }).click();
	await fixture.periodStarted.promise;
	await expect(page.getByText(taskTitle, { exact: true }).last()).toBeVisible();
	await expect(page.locator('[data-task-content-skeleton="list"]')).toHaveCount(0);
	pending.release();
	await expect(page.locator('[data-task-ready="true"]')).toBeVisible();
});

test('a board card opens while the board refreshes, and editing waits for it', async ({ page }) => {
	test.skip(isBaseline, 'Opening during a refresh is asserted against implementation');
	const fixture = new LoadingFixture();
	fixture.taskCanUpdate = true;
	await installFixture(page, fixture);
	await page.goto('/example-co/task');
	await expect(page.locator('[data-task-ready="true"]')).toBeVisible();
	const pending = gate();
	fixture.boardGate = pending.promise;
	fixture.boardStarted = gate();
	await page.getByRole('button', { name: '새로고침', exact: true }).click();
	await fixture.boardStarted.promise;
	await page.locator('[data-task-board-card]').filter({ hasText: taskTitle }).click();
	await expect(page.getByRole('dialog').getByText(taskTitle, { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: '업무 수정', exact: true })).toBeDisabled();
	pending.release();
	await expect(page.getByRole('button', { name: '업무 수정', exact: true })).toBeEnabled();
});

test('partial board stops its directory loading status after directory failure', async ({ page }) => {
	test.skip(isBaseline, 'Terminal partial-load behavior is asserted against implementation');
	const fixture = new LoadingFixture();
	const pending = gate();
	fixture.peopleGate = pending.promise;
	fixture.peopleFailure = true;
	await installFixture(page, fixture);
	await page.goto('/example-co/task');
	await expect(page.locator('[data-task-board-card]').filter({ hasText: taskTitle })).toBeVisible();
	await expect(page.getByRole('status').filter({ hasText: '구성원 정보를 준비' })).toHaveCount(0);
	pending.release();
	await expect(page.locator('main').filter({ hasText: 'Directory read unavailable' }).last()).toBeVisible();
	await expect(page.getByRole('status').filter({ hasText: '구성원 정보를 준비' })).toHaveCount(0);
	await expect(page.locator('[data-task-board-card]').filter({ hasText: taskTitle })).toBeVisible();
});
