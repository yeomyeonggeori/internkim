import { expect, test, type Locator } from '@playwright/test';
import { mockBuzzDisabled } from '../messenger/buzz-test-routes';
import { waitForHydration } from '../support/hydration';
import { expectBackToTakeOneStep, leaveForMore, phoneScreen, stepBack } from './back-one-step';

const longText = Array.from({ length: 60 }, (_, index) => `${index + 1}번째 문단입니다.`).join('\n\n');
const facts = ['금요일 오후에 회고한다.', ...Array.from({ length: 20 }, (_, index) => `기억 ${index + 1}`), `긴 기억. ${longText}`].map((content, index) => ({
	factID: `fact-${index}`, originID: `origin-${index}`, scopeType: 'person', isStatic: true, content, importance: 4, storageStrength: 1, createdAt: '2026-08-01T09:00:00Z', triggerPhrases: []
}));

const manyBefore = Array.from({ length: 30 }, (_, index) => index + 1);

test.use(phoneScreen);

test.beforeEach(async ({ page }) => {
	await mockBuzzDisabled(page);
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/memory/api/facts?**', (route) =>
		route.fulfill({ json: { personID: 'tester', layers: [{ scopeType: 'person', scopeID: 'tester' }], index: { embeddingModel: 'fixture', current: facts.length, stale: 0 }, facts } })
	);
	await page.route(/\/mail\/api\/(bootstrap|messages)\?/, async (route) => {
		const response = await route.fetch();
		const answer = await response.json();
		const newer = manyBefore.map((index) => ({ ...answer.messages[0], uid: 1000 + index, subject: `새 메일 ${index}`, date: '2026-06-19T10:30:00+09:00' }));
		await route.fulfill({ response, json: { ...answer, messages: [...newer, ...answer.messages] } });
	});
	await page.route(/\/files\/api\/list\?/, async (route) => {
		const response = await route.fetch();
		const answer = await response.json();
		const documents = answer.entries.find((entry: { name: string }) => entry.name === '문서');
		const earlier = documents ? manyBefore.map((index) => ({ ...documents, name: `가 ${index}`, agentPath: `${documents.agentPath}-${index}` })) : [];
		await route.fulfill({ response, json: { ...answer, entries: [...earlier, ...answer.entries] } });
	});
});

for (const { name, ...screen } of [
	{ name: 'a mail', path: '/mail', opener: /메일 캐시 동작 확인/, ownBack: '목록으로' },
	{ name: 'a memory', path: '/memory', opener: /긴 기억/, ownBack: '기억 목록' },
	{ name: 'a folder of files', path: '/files', opener: /^문서/ }
]) {
	test(`from ${name} the one back button and the swipe both return to its place in the list, and only then to More`, async ({ page }) => {
		await expectBackToTakeOneStep(page, screen);
	});
}

test('the back button stays beside its header when a scrolled page changes', async ({ page }) => {
	await page.goto('/memory');
	await waitForHydration(page);
	const topOfBack = async () => (await leaveForMore(page).boundingBox())?.y;
	await expect(page.getByRole('button', { name: /금요일 오후에 회고한다/ })).toBeVisible();
	const atRest = await topOfBack();
	await page.locator('[data-app-shell-scroll]').evaluate((scroller) => {
		scroller.insertAdjacentHTML('beforeend', '<div style="height: 3000px"></div>');
		scroller.scrollTop = 1000;
		scroller.insertAdjacentHTML('beforeend', '<div></div>');
	});
	await expect.poll(topOfBack).toBe(atRest);
});

test('a memory opened from far down the list starts below the status bar with the back button beside its title', async ({ page }) => {
	const session = await page.context().newCDPSession(page);
	await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
	await page.goto('/memory');
	await waitForHydration(page);
	await page.getByRole('button', { name: /긴 기억/ }).click();

	const title = page.getByRole('heading', { name: '저장된 기억', exact: true });
	const middleOf = async (locator: Locator) => {
		const box = await locator.boundingBox();
		return box ? Math.round(box.y + box.height / 2) : undefined;
	};
	await expect.poll(async () => (await title.boundingBox())?.y).toBeGreaterThanOrEqual(47);
	await expect.poll(async () => (await middleOf(stepBack(page))) === (await middleOf(title))).toBe(true);
});
