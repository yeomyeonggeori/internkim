import { expect, test, type Page } from '@playwright/test';
import { memberID, notice, readerExternalID, signInToTheCompanyApp, type Conversation } from './company-app-fixture';

const address = `http://127.0.0.1:56801/api/v1/hooks/ikw_${'0'.repeat(64)}`;
const deploys = {
	webhookID: 'webhook-1',
	channelID: notice.id,
	name: '배포 알림',
	holder: { personID: memberID, name: '이샘플' },
	hasHolderLeft: false,
	createdAt: '2027-01-02T00:00:00.000Z'
};

type Webhook = typeof deploys;

async function openChannel(page: Page, { role = 'owner', webhooks = [] as Webhook[], messages = [] as object[] }): Promise<{ asked: string[] }> {
	const asked: string[] = [];
	const channel: Conversation = { ...notice, roleOfExternalID: { [readerExternalID]: role } };
	await signInToTheCompanyApp(page, { conversations: [channel], sockets: [], answerMessages: () => ({ messages, hasMoreBefore: false }) });
	await page.route('**/api/v1/tools/channel_webhook_list/invoke', (route) =>
		route.fulfill({ json: { tool: 'channel_webhook_list', result: { count: webhooks.length, webhooks } } }));
	await page.route('**/api/v1/tools/channel_webhook_delete/invoke', async (route) => {
		const { input } = route.request().postDataJSON();
		asked.push(`delete ${input.webhookHint}`);
		await route.fulfill({ json: { tool: 'channel_webhook_delete', result: webhooks.splice(0, 1)[0] } });
	});
	await page.route('**/api/v1/channel-webhooks', async (route) => {
		const { channelID, name } = route.request().postDataJSON();
		if (webhooks.some((webhook) => webhook.name === name)) return route.fulfill({ status: 409, json: { error: 'taken', errorCode: 'record_duplicate' } });
		asked.push(`make ${name} in ${channelID}`);
		webhooks.push({ ...deploys, webhookID: `webhook-${webhooks.length + 1}`, name });
		await route.fulfill({ json: { webhook: webhooks.at(-1), address } });
	});
	await page.route('**/api/v1/channel-webhooks/*/address', async (route) => {
		asked.push(`replace ${new URL(route.request().url()).pathname.split('/').at(-2)}`);
		await route.fulfill({ json: { webhook: webhooks[0], address } });
	});
	await page.goto(`/messenger?channel=${notice.id}`);
	return { asked };
}

async function openWebhooks(page: Page) {
	await page.getByRole('button', { name: '채널 정보' }).click();
	const details = page.getByRole('dialog', { name: '채널 정보' });
	await details.getByRole('button', { name: '웹훅', exact: true }).click();
	return details;
}

test('whoever manages a channel names a webhook and sees its address once', async ({ page }) => {
	const { asked } = await openChannel(page, {});
	const details = await openWebhooks(page);

	await details.getByRole('button', { name: '웹훅 만들기' }).click();
	const making = page.getByRole('dialog', { name: '웹훅 만들기' });
	await making.getByLabel('이름').fill('배포 알림');
	await making.getByRole('button', { name: '웹훅 만들기' }).click();
	const given = page.getByRole('dialog', { name: '배포 알림 주소' });
	await expect(given.getByText(address, { exact: true })).toBeVisible();
	await given.getByRole('button', { name: '완료' }).click();

	await expect(details.getByRole('list', { name: '웹훅' })).toContainText('배포 알림');
	await expect(page.getByText(address)).toHaveCount(0);
	expect(asked).toEqual([`make 배포 알림 in ${notice.id}`]);
});

test('a name the channel already has is refused where it is typed', async ({ page }) => {
	await openChannel(page, { webhooks: [deploys] });
	const details = await openWebhooks(page);

	await details.getByRole('button', { name: '웹훅 만들기' }).click();
	const making = page.getByRole('dialog', { name: '웹훅 만들기' });
	await making.getByLabel('이름').fill('배포 알림');
	await making.getByRole('button', { name: '웹훅 만들기' }).click();

	await expect(making.getByText('이 채널에 같은 이름의 웹훅이 있습니다.')).toBeVisible();
});

test('a webhook whose holder left says so, and its address is replaced or the webhook deleted behind a confirmation', async ({ page }) => {
	const { asked } = await openChannel(page, { webhooks: [{ ...deploys, holder: { personID: 'left', name: '박예시' }, hasHolderLeft: true }] });
	const details = await openWebhooks(page);
	await expect(details.getByText('주소를 아는 박예시님이 퇴사했습니다. 주소를 바꿔 주세요.')).toBeVisible();

	await details.getByRole('button', { name: '배포 알림 웹훅 메뉴' }).click();
	await page.getByRole('menuitem', { name: '주소 바꾸기' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: '주소 바꾸기' }).click();
	const given = page.getByRole('dialog', { name: '배포 알림 주소' });
	await expect(given.getByText(address, { exact: true })).toBeVisible();
	await given.getByRole('button', { name: '완료' }).click();

	await details.getByRole('button', { name: '배포 알림 웹훅 메뉴' }).click();
	await page.getByRole('menuitem', { name: '웹훅 삭제' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: '웹훅 삭제' }).click();

	await expect(details.getByRole('list', { name: '웹훅' })).toHaveCount(0);
	expect(asked).toEqual(['replace webhook-1', 'delete webhook-1']);
});

test('a member who does not manage the channel is shown no webhooks', async ({ page }) => {
	await openChannel(page, { role: 'member' });
	await page.getByRole('button', { name: '채널 정보' }).click();
	const details = page.getByRole('dialog', { name: '채널 정보' });

	await expect(details.getByRole('button', { name: /^채널 주인/ })).toBeVisible();
	await expect(details.getByRole('button', { name: '웹훅', exact: true })).toHaveCount(0);
});

test('what a webhook posted stands under its name, marked as from outside', async ({ page }) => {
	const posted = { conversationID: notice.id, authorExternalID: 'e'.repeat(64), reactions: [], attachments: [] };
	await openChannel(page, {
		messages: [
			{ ...posted, id: 'm-1', body: '배포가 끝났습니다', postedAt: '2027-01-02T01:00:00.000Z', webhook: { name: '배포 알림' } },
			{ ...posted, id: 'm-2', body: '오류가 늘었습니다', postedAt: '2027-01-02T01:00:10.000Z', webhook: { name: '오류 감시' } }
		]
	});

	await expect(page.locator('[data-message-id="m-1"] [data-slot="message-header"]')).toHaveText(/배포 알림\s*외부/);
	await expect(page.locator('[data-message-id="m-2"] [data-slot="message-header"]')).toHaveText(/오류 감시\s*외부/);
});
