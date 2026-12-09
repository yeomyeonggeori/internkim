import { expect, test } from '@playwright/test';
import { answerTools, recordCompanyComputerCalls, signInToExampleCompany, type ToolCall } from './settings-fixture';

const profile = { schemaVersion: 1, callMe: '샘플 님', about: '예시 소개입니다.', preferences: ['짧게 답해 주세요.'], tone: { register: 'formal' }, language: { default: 'ko' }, morningBriefing: { enabled: true, time: '08:00' }, weeklyReport: { enabled: true, day: 'friday', time: '12:00' } };

test('a member empties a field and it is cleared through persona_profile_update', async ({ page }) => {
	const calls: ToolCall[] = [];
	const capabilities: string[] = [];
	await signInToExampleCompany(page, false);
	await answerTools(page, calls, {
		persona_profile_get: () => profile,
		persona_profile_update: ({ clear, ...given }) => ({ schemaVersion: 1, ...Object.fromEntries(Object.entries({ ...profile, ...given }).filter(([name]) => !(Array.isArray(clear) && clear.includes(name)))) })
	});
	await recordCompanyComputerCalls(page, capabilities);

	await page.goto('/example-co/settings/my-agent/');
	const form = page.getByRole('form', { name: '김인턴이 나를 대하는 방식' });
	const about = form.getByLabel('알아두면 좋은 것');
	await expect(about).toHaveValue('예시 소개입니다.');
	await about.fill('');
	await form.getByRole('button', { name: '저장' }).click();

	await expect.poll(() => calls.find((call) => call.tool === 'persona_profile_update')?.input).toMatchObject({ callMe: '샘플 님', clear: ['about'] });
	const sent = calls.find((call) => call.tool === 'persona_profile_update')?.input ?? {};
	expect(sent).not.toHaveProperty('about');
	expect(sent).not.toHaveProperty('schemaVersion');
	await expect(about).toHaveValue('');
	expect(capabilities.filter((capability) => capability.startsWith('person.persona.user'))).toEqual([]);
});
