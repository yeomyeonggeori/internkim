import { expect, type Page, type Route } from '@playwright/test';
import type { RecordTask, RecordTaskList } from '../../../src/lib/task/task-record';
import { taskWeekOfDate } from '../../../src/lib/task/task-week-code';
import { answerThatTheMemberConsented } from '../support/member-consent';

export const fixtureMemberID = '10000000-0000-4000-8000-000000000001';
const fixtureCompanyID = '20000000-0000-4000-8000-000000000001';
export const fixtureToday = new Date('2026-11-11T12:00:00+09:00');

export type ToolInput = Record<string, unknown>;
export type ToolAnswer = (tool: string, input: ToolInput, route: Route) => Promise<boolean>;

export function november(day: number): string {
	return `2026-11-${String(day).padStart(2, '0')}`;
}

export function fixtureTask(taskID: string, content: string, fields: Partial<RecordTask> = {}): RecordTask {
	return {
		taskID, content, status: 'in_progress', size: 'M', ownerID: fixtureMemberID,
		ownerName: '이샘플', participantIDs: [fixtureMemberID], participantNames: ['이샘플'],
		createdAt: fixtureToday.toISOString(), weekCode: taskWeekOfDate(fixtureToday).code,
		canUpdate: true, canDelete: true, ...fields
	};
}

export function taskListOf(tasks: RecordTask[]): RecordTaskList {
	return {
		scope: 'all', count: tasks.length, tasks,
		registeredLabels: { businesses: [], types: [], sizes: ['S', 'M', 'L'], statuses: ['requested', 'planned', 'in_progress', 'completed', 'paused', 'rejected', 'stopped'] }
	};
}

export function tasksOverlapping(tasks: RecordTask[], input: ToolInput): RecordTask[] {
	const fromDate = String(input.fromDate);
	const toDate = String(input.toDate);
	return tasks.filter((task) => {
		const firstDay = task.startDate ?? task.endDate;
		const lastDay = task.endDate ?? task.startDate;
		return firstDay !== undefined && lastDay !== undefined && firstDay <= toDate && lastDay >= fromDate;
	});
}

export async function openFixtureTaskScreen(page: Page, answer: ToolAnswer): Promise<void> {
	await page.clock.setFixedTime(fixtureToday);
	await page.addInitScript(({ memberID }) => {
		const issuedAt = Math.floor(Date.now() / 1000);
		const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
		localStorage.setItem('sb-127-auth-token', JSON.stringify({
			access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: memberID, iat: issuedAt, exp: issuedAt + 3600 })}.fixture`,
			refresh_token: 'nonfunctional-fixture-refresh', token_type: 'bearer', expires_in: 3600, expires_at: issuedAt + 3600,
			user: { id: memberID, email: 'member@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }
		}));
	}, { memberID: fixtureMemberID });
	await page.route('http://127.0.0.1:56801/**', async (route) => {
		const pathname = new URL(route.request().url()).pathname;
		if (pathname === '/rest/v1/member') {
			await route.fulfill({ json: { id: fixtureMemberID, company_id: fixtureCompanyID, is_admin: true, name: '이샘플', company: { slug: 'example-co', locale: 'ko' } } });
			return;
		}
		if (pathname === '/auth/v1/user') {
			await route.fulfill({ json: { id: fixtureMemberID, email: 'member@example.com' } });
			return;
		}
		await route.fulfill({ json: [] });
	});
	await page.route('**/api/member/me', (route) => route.fulfill({ json: { member: { memberID: fixtureMemberID } } }));
	await page.route('**/agent/api/**', (route) => route.fulfill({ json: {} }));
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/api/v1/tools/*/invoke', (route) => answerTool(route, answer));
	await answerThatTheMemberConsented(page);
	await page.goto('/example-co/task');
}

async function answerTool(route: Route, answer: ToolAnswer): Promise<void> {
	const tool = new URL(route.request().url()).pathname.split('/').at(-2) ?? '';
	if (tool === 'person_list') {
		await route.fulfill({ json: { result: { requesterID: fixtureMemberID, count: 1, people: [{ personID: fixtureMemberID, name: '이샘플', email: 'member@example.com', isAdmin: true, hireDate: '2026-01-01' }] } } });
		return;
	}
	if (tool === 'company_settings_get') {
		await route.fulfill({ json: { result: { timeZone: 'Asia/Seoul' } } });
		return;
	}
	const body: { input?: ToolInput } | null = route.request().postDataJSON();
	if (await answer(tool, body?.input ?? {}, route)) return;
	await route.fulfill({ status: 503, json: { error: 'Tool has no fixture answer' } });
}

export async function expectFixtureBoardLoaded(page: Page, title: string): Promise<void> {
	await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
}
