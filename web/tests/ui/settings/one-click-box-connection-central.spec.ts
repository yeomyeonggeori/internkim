import { expect, test, type Locator, type Page } from '@playwright/test';
import { exampleCompanySlug, member1Email } from '../support/central-test-utils';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { answerCommandWith, insideTheIPhoneApp, invocationsOf, refuseCommandWith, tellTheFollowerOf } from '../support/iphone-app';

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
	isModelKeyOnlyOnTheComputer: false,
	offersCloudKim: false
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
			share: null,
			isCloudKim: false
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

function connectButtonWithABoxWaiting(page: Page): Locator {
	return page.getByRole('button', { name: /김미니 연결\s*\(1\)/ });
}

async function findTheWaitingBox(page: Page): Promise<Locator> {
	await connectButtonWithABoxWaiting(page).click({ timeout: 20_000 });
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: '김미니 찾기' }).click();
	return dialog.getByRole('button', { name: '연결하기' });
}

test('one press in the app connects the box with the code the app read itself', async ({ page }) => {
	await withTheBoxCodePlugin(page);
	await answerCommandWith(page, 'plugin:box-code|read', 'ABCD-EFGH');
	const asked = await withABoxWaiting(page);
	await signInToTheCentralPlane(page, setupPath, member1Email);
	await (await findTheWaitingBox(page)).click();

	await expect(page.getByRole('button', { name: '연결 해제' })).toBeVisible();
	expect(await invocationsOf(page, 'plugin:box-code|read')).toEqual([{ addresses: pairingPageAddresses, publicKey }]);
	expect(asked.verified).toEqual([{ publicKey, pairingCode: 'ABCD-EFGH' }]);
	expect(asked.claimed).toEqual([{ publicKey, ticket: 'T'.repeat(43), intent: 'add' }]);
});

test('the app shows the way to the code only after it could not read it', async ({ page }) => {
	await withTheBoxCodePlugin(page);
	const asked = await withABoxWaiting(page);
	await signInToTheCentralPlane(page, setupPath, member1Email);
	const connect = await findTheWaitingBox(page);
	await expect(connect).toBeVisible();
	await expect(page.getByLabel('연결 코드')).toHaveCount(0);
	await refuseCommandWith(page, 'plugin:box-code|read', { reason: 'tooOldToAnswer' });
	await connect.click();

	await expect(page.getByText('자동으로 연결하지 못했습니다.')).toBeVisible();
	await expect(page.getByRole('link', { name: '코드 보기' })).toBeFocused();
	await expect(page.getByRole('link', { name: '코드 보기' })).toHaveAttribute('href', 'http://192.168.0.7:18088/?to=app');
	await expect(page.getByLabel('연결 코드')).toBeVisible();
	expect(asked.verified).toEqual([]);
});

test('an app no page can hand a code to asks for the code to be typed', async ({ page }) => {
	await withTheBoxCodePlugin(page, false);
	await withABoxWaiting(page);
	await signInToTheCentralPlane(page, setupPath, member1Email);
	const connect = await findTheWaitingBox(page);
	await expect(connect).toBeVisible();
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
	await (await findTheWaitingBox(page)).click();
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
	await expect(connectButtonWithABoxWaiting(page)).toBeVisible({ timeout: 20_000 });
	await page.goto('about:blank');
	await page.goto(`${setupPath}/#box=${publicKey}&code=ABCD-EFGH`);
	await expect(connectButtonWithABoxWaiting(page)).toBeVisible({ timeout: 20_000 });
	await expect.poll(() => page.url()).not.toContain('ABCD');
	await expect(page.getByRole('alert').filter({ hasText: '전달된 코드를 쓰지 못했습니다.' })).toBeVisible();
	expect(asked.verified).toEqual([]);
	expect(asked.claimed).toEqual([]);
});

const secondKey = 'B'.repeat(43);

async function withASecondBoxWaiting(page: Page): Promise<{ verified: unknown[]; claimed: unknown[]; unreadableReads: number }> {
	const asked: { verified: unknown[]; claimed: unknown[]; unreadableReads: number } = { verified: [], claimed: [], unreadableReads: 0 };
	await page.context().route('**/api/company/box/verification', async (route) => {
		asked.verified.push(route.request().postDataJSON());
		await route.fulfill({
			json: { ticket: 'T'.repeat(43), publicKey: secondKey, hostName: 'kimmini-2', publicAddress: '198.51.100.7', companyName: '샘플 회사' }
		});
	});
	await page.context().route('**/api/company/box', async (route) => {
		if (route.request().method() === 'POST') {
			asked.claimed.push(route.request().postDataJSON());
			await route.fulfill({ json: connected });
			return;
		}
		if (asked.unreadableReads > 0) {
			asked.unreadableReads -= 1;
			await route.fulfill({ status: 503, json: { message: 'the list could not be read' } });
			return;
		}
		const waiting = { publicKey: secondKey, announcedAt: new Date().toISOString(), hostName: 'kimmini-2', pairingPageAddresses };
		await route.fulfill({ json: { ...connected, empty: [waiting] } });
	});
	return asked;
}

async function askForTheCodeOf(page: Page, key: string) {
	await page.evaluate(
		([boxKey, companySlug]) =>
			localStorage.setItem('internkim.box-waiting-for-its-code', JSON.stringify({ companySlug, publicKey: boxKey, until: Date.now() + 60_000 })),
		[key, exampleCompanySlug] as const
	);
}

test('a handed code waits for the box list before asking whether to add or replace', async ({ page }) => {
	const asked = await withASecondBoxWaiting(page);
	await signInToTheCentralPlane(page, setupPath, member1Email);
	await expect(page.getByRole('button', { name: '연결 해제' })).toBeVisible({ timeout: 20_000 });
	await askForTheCodeOf(page, secondKey);
	asked.unreadableReads = 3;
	await page.goto('about:blank');
	await page.goto(`${setupPath}/#box=${secondKey}&code=ABCD-EFGH`);
	await expect(page.getByText('이 김미니를 샘플 회사에 연결할까요?')).toBeVisible({ timeout: 30_000 });
	expect(asked.claimed).toEqual([]);
});

test('a cancelled connection goes on in another tab with the code that was already verified', async ({ page }) => {
	const asked = await withASecondBoxWaiting(page);
	await signInToTheCentralPlane(page, setupPath, member1Email);
	await expect(page.getByRole('button', { name: '연결 해제' })).toBeVisible({ timeout: 20_000 });
	await askForTheCodeOf(page, secondKey);
	for (const tab of [await page.context().newPage(), await page.context().newPage()]) {
		await tab.goto(`${setupPath}/#box=${secondKey}&code=ABCD-EFGH`);
		await expect(tab.getByText('이 김미니를 샘플 회사에 연결할까요?')).toBeVisible({ timeout: 30_000 });
		await tab.getByRole('dialog').getByRole('button', { name: '취소' }).first().click();
		await expect(tab.getByText('이 김미니를 샘플 회사에 연결할까요?')).toBeHidden();
	}
	expect(asked.verified).toEqual([{ publicKey: secondKey, pairingCode: 'ABCD-EFGH' }]);
});

test('a code handed to the app connects on setup and is left alone elsewhere', async ({ page }) => {
	await withTheBoxCodePlugin(page);
	await answerCommandWith(page, 'plugin:box-code|take_handed_code', { publicKey, code: 'ABCD-EFGH' });
	const asked = await withABoxWaiting(page);
	await signInToTheCentralPlane(page, setupPath, member1Email);
	await expect(connectButtonWithABoxWaiting(page)).toBeVisible({ timeout: 20_000 });
	await askForTheCodeOf(page, publicKey);
	await expect.poll(async () => (await invocationsOf(page, 'plugin:box-code|follow_handed_code')).length).toBe(1);

	await page.locator('a[href*="/settings/"]:not([href*="setup"])').first().click();
	await expect.poll(() => page.url()).not.toContain('setup');
	await expect(connectButtonWithABoxWaiting(page)).toHaveCount(0);
	await tellTheFollowerOf(page, 'plugin:box-code|follow_handed_code', 'onHanded');
	expect(await invocationsOf(page, 'plugin:box-code|take_handed_code')).toEqual([]);

	await page.goBack();
	await expect.poll(async () => (await invocationsOf(page, 'plugin:box-code|follow_handed_code')).length).toBe(2);
	await tellTheFollowerOf(page, 'plugin:box-code|follow_handed_code', 'onHanded');
	await expect(page.getByRole('button', { name: '연결 해제' })).toBeVisible({ timeout: 20_000 });
	expect(asked.claimed).toEqual([{ publicKey, ticket: 'T'.repeat(43), intent: 'add' }]);
});
