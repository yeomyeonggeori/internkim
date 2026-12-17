import { expect, test, type Route } from '@playwright/test';
import { answerTheCompanyComputer, signIn, type Call } from './company-computer-fixture';

const handoffID = 'handoff-secret-1';
const sealingKey = 'xVuioYRauZauh9qo1qCc23tIw2AEMb0JT5ZWSmo-e2w';
const password = 'correct horse battery';
const requirement = { name: 'github', purpose: 'GitHub 로그인', bindingKind: 'origin', bindingTarget: 'https://github.com', plainFields: ['아이디'], secretFields: ['비밀번호'] };

type Kept = { body: string };

async function openTheSecretPage(page: import('@playwright/test').Page, kept: Kept[], offered: typeof requirement & { owner?: string } = requirement) {
	const calls: Call[] = [];
	await signIn(page);
	await answerTheCompanyComputer(page, calls, (call) => {
		if (call.capability === 'person.browser.handoff.watch') {
			const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
			return { status: 200, body: { handoffID, place: 'secret', step: offered.purpose, app: '', signInOrigin: '', expiresAt, requirement: offered } };
		}
		if (call.capability === 'person.browser.handoff.finish') return { status: 200, body: { status: call.body.outcome } };
		return { status: 200, body: {} };
	});
	await page.route('**/api/v1/tools/secret_sealing_key_get/invoke', (route: Route) =>
		route.fulfill({ json: { result: { companyID: '20000000-0000-4000-8000-000000000001', memberID: '10000000-0000-4000-8000-000000000001', sealingKey } } })
	);
	await page.route('**/api/v1/tools/secret_add/invoke', (route: Route) => {
		kept.push({ body: route.request().postData() ?? '' });
		return route.fulfill({ json: { result: { name: 'github', purpose: 'GitHub 로그인', bindingKind: 'origin', bindingTarget: 'https://github.com', plainFields: [{ label: '아이디', value: 'sample' }], secretFields: ['비밀번호'], keptAt: new Date().toISOString() } } });
	});
	await page.goto(`/example-co/handoff/${handoffID}`);
	return calls;
}

test('a secret is entered on its own page, sealed before it leaves the browser, and the handoff ends done', async ({ page }, testInfo) => {
	const kept: Kept[] = [];
	const calls = await openTheSecretPage(page, kept);

	await expect(page.getByRole('heading', { name: 'GitHub 로그인' })).toBeVisible();
	await expect(page.getByText('https://github.com에서만 쓰여요.')).toBeVisible();
	await expect(page.getByText('내 비밀로 저장돼요.')).toBeVisible();
	await page.getByLabel('아이디').fill('sample');
	await page.getByLabel('비밀번호').fill(password);
	await expect(page.getByLabel('비밀번호')).toHaveAttribute('type', 'password');
	await page.screenshot({ path: testInfo.outputPath('secret-entry.png') });
	await page.getByRole('button', { name: '저장' }).click();

	await expect(page.getByText('완료했어요')).toBeVisible();
	expect(kept).toHaveLength(1);
	expect(kept[0].body).not.toContain(password);
	const { input } = JSON.parse(kept[0].body) as { input: { plainFields: unknown; secretFields: { label: string; sealed: { recipient: string } }[] } };
	expect(input.plainFields).toEqual([{ label: '아이디', value: 'sample' }]);
	expect(input.secretFields.map((field) => [field.label, field.sealed.recipient])).toEqual([['비밀번호', sealingKey]]);
	expect(calls.find((call) => call.capability === 'person.browser.handoff.finish')?.body).toEqual({ handoffID, outcome: 'done' });
});

test('a company secret says so on its page and is kept as the company\'s', async ({ page }) => {
	const kept: Kept[] = [];
	await openTheSecretPage(page, kept, { ...requirement, owner: 'company' });

	await expect(page.getByText('회사 비밀로 저장돼요.')).toBeVisible();
	await page.getByLabel('아이디').fill('sample');
	await page.getByLabel('비밀번호').fill(password);
	await page.getByRole('button', { name: '저장' }).click();

	await expect(page.getByText('완료했어요')).toBeVisible();
	expect((JSON.parse(kept[0].body) as { input: { owner: string } }).input.owner).toBe('company');
});

test('a request bound nowhere a secret can be is shown as such and only closes', async ({ page }) => {
	const kept: Kept[] = [];
	const calls = await openTheSecretPage(page, kept, { ...requirement, bindingTarget: 'http://github.com' });

	await expect(page.getByText('이 요청은 저장할 수 없어요')).toBeVisible();
	await expect(page.getByLabel('비밀번호')).toHaveCount(0);
	await page.getByRole('button', { name: '그만두기' }).click();

	await expect(page.getByText('넘겨받기를 그만뒀어요')).toBeVisible();
	expect(kept).toHaveLength(0);
	expect(calls.find((call) => call.capability === 'person.browser.handoff.finish')?.body).toEqual({ handoffID, outcome: 'abandoned' });
});
