import { expect, test, type Page } from '@playwright/test';
import { answerTools, recordCompanyComputerCalls, signInToExampleCompany, type ToolCall } from './settings-fixture';

type JSONObject = Record<string, unknown>;

const storedProfile: JSONObject = { schemaVersion: 1, callMe: '샘플 님', about: '예시 소개입니다.', preferences: ['짧게 답해 주세요.'], tone: { register: 'formal', traits: ['calm', 'warm'] }, language: { default: 'ko' }, morningBriefing: { enabled: true, time: '08:00' }, weeklyReport: { enabled: true, day: 'friday', time: '12:00' } };

function isObject(value: unknown): value is JSONObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mergedAsTheHostMerges(stored: JSONObject, change: JSONObject): JSONObject {
	const changed = Object.entries(change).map(([name, value]) => {
		const before = stored[name];
		return [name, isObject(value) ? mergedAsTheHostMerges(isObject(before) ? before : {}, value) : value];
	});
	return { ...stored, ...Object.fromEntries(changed) };
}

async function openMyAgent(page: Page) {
	const calls: ToolCall[] = [];
	const host = { profile: storedProfile };
	await signInToExampleCompany(page, false);
	await answerTools(page, calls, {
		persona_profile_get: () => host.profile,
		persona_profile_update: (change) => (host.profile = mergedAsTheHostMerges(host.profile, change))
	});
	await recordCompanyComputerCalls(page, []);
	await page.goto('/example-co/settings/my-agent/');
	const reports = page.getByRole('region', { name: '정기 보고', exact: true });
	return {
		host,
		form: page.getByRole('form', { name: '나를 대하는 방식' }),
		morningBriefing: reports.getByRole('switch', { name: '아침 브리핑', exact: true }),
		weeklyReport: reports.getByRole('switch', { name: '주간 보고', exact: true }),
		changesSent: () => calls.filter((call) => call.tool === 'persona_profile_update').map((call) => call.input)
	};
}

test('saving an emptied form sends the form alone, and shows a report the agent turned off meanwhile', async ({ page }) => {
	const { host, form, morningBriefing, changesSent } = await openMyAgent(page);
	const calm = form.getByRole('button', { name: '차분한', exact: true });
	const warm = form.getByRole('button', { name: '따뜻한', exact: true });
	await expect(calm).toHaveAttribute('aria-pressed', 'true');
	await expect(morningBriefing).toBeChecked();
	host.profile = { ...storedProfile, morningBriefing: { enabled: false, time: '08:00' } };

	await form.getByLabel('나를 부르는 말').fill('');
	await form.getByLabel('알아두면 좋은 것').fill('');
	await form.getByLabel('나와 일하는 방식').fill('');
	await calm.click();
	await warm.click();
	await form.getByRole('button', { name: '저장' }).click();

	await expect(morningBriefing).not.toBeChecked();
	await expect(calm).toHaveAttribute('aria-pressed', 'false');
	await expect(warm).toHaveAttribute('aria-pressed', 'false');
	expect(changesSent()).toEqual([{ callMe: '', about: '', preferences: [], tone: { register: 'formal', traits: [] }, language: { default: 'ko' } }]);
});

test('turning a report off sends that report alone', async ({ page }) => {
	const { weeklyReport, changesSent } = await openMyAgent(page);

	await weeklyReport.uncheck();

	await expect.poll(changesSent).toEqual([{ weeklyReport: { enabled: false, day: 'friday', time: '12:00' } }]);
});
