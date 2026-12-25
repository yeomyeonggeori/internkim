import { expect, test, type Page } from '@playwright/test';
import { exampleCompanySlug, member1Email } from '../support/central-test-utils';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { answerCommandWith, insideTheIPhoneApp, invocationsOf, refuseCommandWith } from '../support/iphone-app';

test.describe.configure({ timeout: 60_000 });
test.use({ locale: 'ko-KR' });

const setupPath = `/${exampleCompanySlug}/settings/setup`;
const publicKey = 'oYwaGe-VYDGlZRd4ButkPDL65UP6m3BBNTUfLugolZI';
const pairingPageAddresses = ['http://kimmini.local:18088/', 'http://192.168.0.7:18088/'];
const noBoxes = {
	boxes: [],
	sealingKey: null,
	hasModelKey: false,
	newestBackupAt: null,
	creditsCanPayForModels: false,
	usesOwnModelKey: true,
	paidBy: 'nothing',
	isPayerChangeWaiting: false,
	isModelKeyOnlyOnTheComputer: false
};
const connected = {
	...noBoxes,
	sealingKey: publicKey,
	boxes: [
		{
			companyID: exampleCompanySlug,
			publicKey,
			encryptionKey: publicKey,
			hostName: 'kimmini',
			site: '',
			lastSeenAt: null,
			holdsCompanyKey: true,
			hasAdminAccount: false,
			isReady: false,
			share: null
		}
	]
};

async function withABoxWaiting(page: Page): Promise<{ verified: unknown[]; claimed: unknown[] }> {
	const asked: { verified: unknown[]; claimed: unknown[] } = { verified: [], claimed: [] };
	await page.route('**/api/company/box/verification', async (route) => {
		asked.verified.push(route.request().postDataJSON());
		await route.fulfill({
			json: { ticket: 'T'.repeat(43), publicKey, hostName: 'kimmini', publicAddress: '198.51.100.7', companyName: '샘플 회사' }
		});
	});
	await page.route('**/api/company/box', async (route) => {
		if (route.request().method() === 'POST') {
			asked.claimed.push(route.request().postDataJSON());
			await route.fulfill({ json: connected });
			return;
		}
		const waiting = { publicKey, announcedAt: new Date().toISOString(), hostName: 'kimmini', pairingPageAddresses };
		await route.fulfill({ json: asked.claimed.length > 0 ? { ...connected, empty: [] } : { ...noBoxes, empty: [waiting] } });
	});
	return asked;
}

async function withTheBoxCodePlugin(page: Page, takesHandedCodes = true) {
	await insideTheIPhoneApp(page);
	await page.addInitScript((takes) => Object.defineProperty(window, '__INTERNKIM_BOX_CODE__', { value: { takesHandedCodes: takes } }), takesHandedCodes);
}

test('one press in the app connects the box with the code the app read itself', async ({ page }) => {
	await withTheBoxCodePlugin(page);
	await answerCommandWith(page, 'plugin:box-code|read', 'ABCD-EFGH');
	const asked = await withABoxWaiting(page);
	await signInToTheCentralPlane(page, setupPath, member1Email);
	await page.getByRole('button', { name: '연결하기' }).click({ timeout: 20_000 });

	await expect(page.getByRole('button', { name: '연결 해제' })).toBeVisible();
	expect(await invocationsOf(page, 'plugin:box-code|read')).toEqual([{ addresses: pairingPageAddresses, publicKey }]);
	expect(asked.verified).toEqual([{ publicKey, pairingCode: 'ABCD-EFGH' }]);
	expect(asked.claimed).toEqual([{ publicKey, ticket: 'T'.repeat(43), intent: 'add' }]);
});

test('the app shows the way to the code only after it could not read it', async ({ page }) => {
	await withTheBoxCodePlugin(page);
	const asked = await withABoxWaiting(page);
	await signInToTheCentralPlane(page, setupPath, member1Email);
	const connect = page.getByRole('button', { name: '연결하기' });
	await expect(connect).toBeVisible({ timeout: 20_000 });
	await expect(page.getByLabel('연결 코드')).toHaveCount(0);
	await refuseCommandWith(page, 'plugin:box-code|read', { reason: 'tooOldToAnswer' });
	await connect.click();

	await expect(page.getByText('자동으로 연결하지 못했습니다.')).toBeVisible();
	await expect(page.getByRole('link', { name: '코드 보기' })).toHaveAttribute('href', 'http://192.168.0.7:18088/?to=app');
	await expect(page.getByLabel('연결 코드')).toBeVisible();
	expect(asked.verified).toEqual([]);
});

test('an app no page can hand a code to asks for the code to be typed', async ({ page }) => {
	await withTheBoxCodePlugin(page, false);
	await withABoxWaiting(page);
	await signInToTheCentralPlane(page, setupPath, member1Email);
	const connect = page.getByRole('button', { name: '연결하기' });
	await expect(connect).toBeVisible({ timeout: 20_000 });
	await refuseCommandWith(page, 'plugin:box-code|read', { reason: 'tooOldToAnswer' });
	await connect.click();

	await expect(page.getByText('열린 페이지에 보이는 코드를 입력하세요.')).toBeVisible();
	await expect(page.getByRole('link', { name: '코드 보기' })).toHaveAttribute('href', 'http://192.168.0.7:18088/');
	expect(await invocationsOf(page, 'plugin:box-code|follow_handed_code')).toEqual([]);
});

test('a browser opens the code page and connects when the code comes back', async ({ page, context }) => {
	const asked = await withABoxWaiting(page);
	await context.route('http://192.168.0.7:18088/**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>code</p>' }));
	await signInToTheCentralPlane(page, setupPath, member1Email);
	await page.getByRole('button', { name: '연결하기' }).click({ timeout: 20_000 });
	const opened = context.waitForEvent('page');
	await page.getByRole('link', { name: '코드 보기' }).click();
	expect((await opened).url()).toBe(`http://192.168.0.7:18088/?to=web&company=${exampleCompanySlug}`);

	await page.goto('about:blank');
	await page.goto(`${setupPath}/#box=${publicKey}&code=ABCD-EFGH`);
	await expect(page.getByRole('button', { name: '연결 해제' })).toBeVisible({ timeout: 20_000 });
	expect(asked.verified).toEqual([{ publicKey, pairingCode: 'ABCD-EFGH' }]);
	expect(page.url()).not.toContain('ABCD');
});

test('a link nobody asked for connects nothing', async ({ page }) => {
	const asked = await withABoxWaiting(page);
	await signInToTheCentralPlane(page, setupPath, member1Email);
	await expect(page.getByRole('button', { name: '연결하기' })).toBeVisible({ timeout: 20_000 });
	await page.goto('about:blank');
	await page.goto(`${setupPath}/#box=${publicKey}&code=ABCD-EFGH`);
	await expect(page.getByRole('button', { name: '연결하기' })).toBeVisible({ timeout: 20_000 });
	await expect.poll(() => page.url()).not.toContain('ABCD');
	expect(asked.verified).toEqual([]);
	expect(asked.claimed).toEqual([]);
});
