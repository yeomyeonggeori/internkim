import { expect, test, type Page } from '@playwright/test';
import { answerTools, recordCompanyComputerCalls, signInToExampleCompany, type ToolCall } from './settings-fixture';

const identity = { schemaVersion: 1, names: ['김인턴', 'Intern Kim', '인턴킴'], handle: 'internkim', role: '업무 보조', introduction: '검증 가능한 도움을 제공합니다.' };

function identityCard(page: Page) {
	return page.locator('[data-slot="card"]').filter({ has: page.locator('[data-slot="card-title"]').filter({ hasText: /^이름과 소개$/ }) });
}

test('an administrator saves a nickname through the identity tools', async ({ page }) => {
	const calls: ToolCall[] = [];
	const capabilities: string[] = [];
	await signInToExampleCompany(page, true);
	await answerTools(page, calls, {
		persona_identity_get: () => identity,
		persona_identity_update: (input) => ({ ...identity, ...input })
	});
	await recordCompanyComputerCalls(page, capabilities);

	await page.goto('/example-co/settings/agent/');
	const card = identityCard(page);
	await expect(card.getByText('김인턴', { exact: true })).toBeVisible();
	await card.getByRole('button', { name: '별명 추가' }).click();
	await card.getByRole('textbox', { name: '별명 추가' }).fill('샘플봇');
	await card.getByRole('textbox', { name: '별명 추가' }).press('Enter');
	await card.getByRole('button', { name: '저장' }).click();

	await expect.poll(() => calls.find((call) => call.tool === 'persona_identity_update')?.input).toEqual({
		names: ['김인턴', 'Intern Kim', '인턴킴', '샘플봇'],
		handle: 'internkim',
		role: '업무 보조',
		introduction: '검증 가능한 도움을 제공합니다.'
	});
	await expect(card.getByRole('button', { name: '저장' })).toBeDisabled();
	expect(capabilities.filter((capability) => capability.startsWith('person.persona.identity'))).toEqual([]);
});
