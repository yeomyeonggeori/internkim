import { expect, test, type Page } from '@playwright/test';
import { mockDeviceMessenger, type MockConversation } from './messenger-device-mock';

const reader = { id: 'loading-reader', email: 'reader@example.com' };
const conversations: MockConversation[] = [{ id: 'loading-channel', name: '샘플광장', kind: 'group', myRole: 'member' }];
const message = { id: 'loading-message', sender: { id: 'sample-person', name: '이샘플' }, text: '확인된 대화 내용', sentAt: '2026-10-06T02:00:00Z' };

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });
test.beforeEach(async ({ page }) => {
	expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
	await page.clock.setFixedTime(new Date('2026-10-06T03:00:00Z'));
	await mockDeviceMessenger(page, reader, conversations, [message]);
	await page.route('**/agent/api/person-pictures', route => route.fulfill({ json: {} }));
	await page.route('**/agent/api/custom-emoji', route => route.fulfill({ json: { emojis: [] } }));
});

test('people failure is an error and retry returns actual people', async ({ page }) => {
	await page.goto('/messenger?channel=loading-channel');
	await expect(page.getByText(message.text)).toBeVisible();
	let fail = true;
	await page.route('**/agent/api/people', route => route.fulfill(fail ? { status: 503, body: 'Directory unavailable' } : { json: { people: [{ id: 'sample-person', name: '박예시' }] } }));
	await page.getByRole('button', { name: '새 개인 메시지', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('alert')).toHaveText('Directory unavailable');
	await expect(dialog.getByText('대화할 사람이 없습니다')).toHaveCount(0);
	await expect(dialog.locator('[data-messenger-list-skeleton]')).toHaveCount(0);
	fail = false;
	await dialog.getByRole('button', { name: '다시 시도' }).click();
	await expect(dialog.getByText('박예시')).toBeVisible();
});

test('failed initial conversation list stops skeletons and retries initial selection', async ({ page }) => {
	let fail = true;
	await page.route('**/agent/api/channels', route => route.fulfill(fail ? { status: 503, body: 'Conversations unavailable' } : { json: { conversations } }));
	await page.goto('/messenger?channel=loading-channel');
	await expect(page.getByRole('alert').filter({ hasText: 'Conversations unavailable' }).first()).toBeVisible();
	await expect(page.locator('[data-messenger-list-skeleton], [data-message-skeleton]')).toHaveCount(0);
	fail = false;
	await page.getByRole('button', { name: '다시 시도', exact: true }).last().click();
	await expect(page).toHaveURL(/channel=loading-channel/);
	await expect(page.getByText(message.text)).toBeVisible();
});
