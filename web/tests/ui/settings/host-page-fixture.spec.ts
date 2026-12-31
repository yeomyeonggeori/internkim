import { expect, test, type Page } from '@playwright/test';
import type { AdminPasswordStatus, CompanyBoxes, ConnectedBox, EmptyBox, WifiChangeStatus } from '../../../src/lib/company/box';
import { prepareWorkspaceLoading, WorkspaceLoadingFixture } from '../shell/workspace-loading-fixture';

const memberID = '10000000-0000-4000-8000-000000000001';
const companyID = '20000000-0000-4000-8000-000000000001';

const officeBox: ConnectedBox = {
	companyID,
	publicKey: `${'A'.repeat(39)}c3d4`,
	encryptionKey: 'B'.repeat(43),
	hostName: null,
	site: '본사',
	lastSeenAt: '2026-10-06T02:57:00Z',
	holdsCompanyKey: true,
	hasAdminAccount: true,
	isReady: true,
	share: null,
	isCloudKim: false
};

const newBox: EmptyBox = {
	publicKey: `${'C'.repeat(39)}e5f6`,
	announcedAt: '2026-10-06T02:59:00Z',
	hostName: null,
	pairingPageAddresses: []
};

const keptSeal = {
	recipient: 'E'.repeat(43),
	credentialID: 'sample-credential-id',
	sealed: { version: 1, recipient: 'E'.repeat(43), enc: 'F'.repeat(43), ciphertext: 'c2VhbGVk' },
	askedAt: '2026-10-01T03:00:00Z',
	sealedAt: '2026-10-01T03:01:00Z'
};

class HostPageFixture extends WorkspaceLoadingFixture {
	boxes: CompanyBoxes = {
		boxes: [officeBox],
		sealingKey: 'D'.repeat(43),
		hasModelKey: true,
		newestBackupAt: null,
		creditsCanPayForModels: true,
		usesOwnModelKey: false,
		paidBy: 'subscription',
		isPayerChangeWaiting: false,
		isModelKeyOnlyOnTheComputer: false,
		offersCloudKim: false
	};
	waiting: EmptyBox[] = [newBox];
	adminPassword: AdminPasswordStatus = { hasAdminAccount: true, pendingSettingID: null, outcome: null };
	wifi: WifiChangeStatus = {
		pendingRequestID: null,
		outcome: null,
		nearbyNetworks: [
			{ ssid: 'sample-annex', signalPercent: 90, isSecured: true, isConnected: false },
			{ ssid: 'sample-office', signalPercent: 70, isSecured: true, isConnected: true }
		],
		scannedAt: '2026-10-06T02:58:00Z'
	};

	tool(name: string, input: Record<string, unknown>): unknown {
		if (name !== 'host_version_get') return super.tool(name, input);
		return {
			installedVersion: '0.0.7',
			channel: 'stable',
			updateMethod: 'apt',
			latestStable: { version: '0.0.8', publishedAt: '2026-10-05T03:00:00Z' },
			previousStable: { version: '0.0.6', publishedAt: '2026-09-05T03:00:00Z' },
			isUpdateAvailable: true
		};
	}

	connectTheNewBox(): void {
		const connected = { ...officeBox, publicKey: newBox.publicKey, site: '', isReady: false };
		this.boxes = { ...this.boxes, boxes: [...this.boxes.boxes, connected] };
		this.waiting = [];
	}

	startCloudKim(): void {
		const cloudKim = { ...officeBox, publicKey: `${'G'.repeat(39)}h7i8`, hostName: 'cloud-kim', site: '', hasAdminAccount: false, isReady: false, isCloudKim: true };
		this.boxes = { ...this.boxes, boxes: [...this.boxes.boxes, cloudKim], offersCloudKim: false };
	}

	removeCloudKim(): void {
		this.boxes = { ...this.boxes, boxes: this.boxes.boxes.filter((box) => !box.isCloudKim), offersCloudKim: true };
	}

	placeTheBoxes(site: string): void {
		this.boxes = { ...this.boxes, boxes: this.boxes.boxes.map((box) => ({ ...box, site })) };
	}

	joinTheWifi(requestID: string): void {
		this.wifi = { ...this.wifi, pendingRequestID: null, outcome: { requestID, result: 'joined', reportedAt: '2026-10-06T03:00:00Z' } };
	}
}

test.use({ locale: 'ko-KR' });

async function answerForTheBoxes(page: Page, fixture: HostPageFixture): Promise<void> {
	await page.route('**/api/company/host-setup', (route) =>
		route.fulfill({
			json: { company: { id: companyID, name: '예시 회사', slug: 'example-co' }, hasConfiguration: true, lastSeenAt: officeBox.lastSeenAt }
		})
	);
	await page.route('**/api/company/box', (route) => {
		const method = route.request().method();
		if (method === 'GET') return route.fulfill({ json: { ...fixture.boxes, empty: fixture.waiting } });
		const { site }: { site?: string } = route.request().postDataJSON();
		if (method === 'POST') fixture.connectTheNewBox();
		if (method === 'PUT' && site !== undefined) fixture.placeTheBoxes(site);
		return route.fulfill({ json: fixture.boxes });
	});
	await page.route('**/api/company/cloud-kim', (route) => {
		if (route.request().method() === 'POST') fixture.startCloudKim();
		else fixture.removeCloudKim();
		return route.fulfill({ json: fixture.boxes });
	});
	await page.route('**/api/company/box/verification', (route) =>
		route.fulfill({
			json: { ticket: 'T'.repeat(43), publicKey: newBox.publicKey, hostName: null, publicAddress: '203.0.113.7', companyName: '예시 회사' }
		})
	);
	await page.route('**/api/company/box/company-key', (route) => route.fulfill({ json: { seals: [keptSeal] } }));
	await page.route('**/api/company/box/wifi**', (route) => {
		if (route.request().method() === 'PUT') {
			const { requestID }: { requestID: string } = route.request().postDataJSON();
			fixture.wifi = { ...fixture.wifi, pendingRequestID: requestID, outcome: null };
		}
		return route.fulfill({ json: { status: fixture.wifi } });
	});
	await page.route('**/api/company/box/admin-password**', (route) => {
		if (route.request().method() === 'PUT') {
			const { settingID }: { settingID: string } = route.request().postDataJSON();
			fixture.adminPassword = { ...fixture.adminPassword, pendingSettingID: settingID };
		}
		return route.fulfill({ json: { status: fixture.adminPassword } });
	});
}

async function openHostPage(page: Page, fixture = new HostPageFixture()): Promise<HostPageFixture> {
	await prepareWorkspaceLoading(page, fixture);
	await answerForTheBoxes(page, fixture);
	await page.goto('/example-co/settings/host/');
	return fixture;
}

async function signInAsAPlainMember(page: Page): Promise<void> {
	await page.route(
		(address) => address.pathname === '/rest/v1/member',
		(route) =>
			route.fulfill({
				json: { id: memberID, company_id: companyID, is_admin: false, name: '이샘플', company: { slug: 'example-co', locale: 'ko' } }
			})
	);
}

function blockNamed(page: Page, name: string) {
	return page.getByRole('region', { name, exact: true });
}

function officeBoxOn(page: Page) {
	return blockNamed(page, '연결된 컴퓨터').getByRole('group', { name: '…c3d4' });
}

test('a plain member sees only the version, with nothing to press', async ({ page }) => {
	await prepareWorkspaceLoading(page, new HostPageFixture());
	await signInAsAPlainMember(page);
	await page.goto('/example-co/settings/host/');
	const version = blockNamed(page, '버전');

	await expect(version.getByText('0.0.7', { exact: true })).toBeVisible({ timeout: 20000 });
	await expect(version.getByText('최신 안정 버전 0.0.8 · 2026. 10. 5. 배포', { exact: true })).toBeVisible();
	await expect(version.getByText('업데이트 있음', { exact: true })).toHaveCount(0);
	await expect(page.getByRole('main').getByRole('region')).toHaveCount(1);
	await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
});

test('an administrator sees the box, who pays, the version and the first conversation, and moves the box', async ({ page }) => {
	await openHostPage(page);
	const box = officeBoxOn(page);

	await expect(box.getByText('준비됨', { exact: true })).toBeVisible({ timeout: 20000 });
	await expect(box.getByText('…c3d4 · 마지막 확인 3분 전', { exact: true })).toBeVisible();
	await expect(blockNamed(page, '연결된 컴퓨터').getByText('보관 중', { exact: true })).toBeVisible();
	await expect(blockNamed(page, 'AI 사용료').getByText('구독 사용 중', { exact: true })).toBeVisible();
	await expect(blockNamed(page, '버전').getByRole('button', { name: '지금 업데이트', exact: true })).toBeVisible();
	await expect(blockNamed(page, '버전').getByRole('button', { name: '이전 버전으로 되돌리기', exact: true })).toBeVisible();
	await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(['연결된 컴퓨터', 'AI 사용료', '버전', '첫 대화']);

	await box.getByRole('button', { name: '위치 바꾸기', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: '위치 바꾸기', exact: true });
	const site = dialog.getByLabel('위치', { exact: true });
	await expect(site).toHaveValue('본사');
	await site.fill('별관');
	await dialog.getByRole('button', { name: '저장', exact: true }).click();

	await expect(dialog).toBeHidden();
	await expect(box.getByText('별관 · 전기와 인터넷을 같이 쓰는 박스끼리 같은 이름을 적습니다.', { exact: true })).toBeVisible();
});

test('a box is sent to another Wi-Fi, and its row says when it has joined', async ({ page }) => {
	const fixture = await openHostPage(page);
	const box = officeBoxOn(page);
	await expect(box.getByText('sample-office에 연결됨', { exact: true })).toBeVisible({ timeout: 20000 });

	await box.getByRole('button', { name: 'Wi-Fi 바꾸기', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Wi-Fi 바꾸기', exact: true });
	await dialog.getByLabel('Wi-Fi 이름(SSID)', { exact: true }).click();
	await page.getByRole('option', { name: 'sample-annex (보안)', exact: true }).click();
	await dialog.getByLabel('Wi-Fi 비밀번호', { exact: true }).fill('sample-password');
	await dialog.getByRole('button', { name: '적용', exact: true }).click();

	await expect(dialog).toBeHidden();
	await expect(box.getByText('sample-office에 연결됨 · 적용 중…', { exact: true })).toBeVisible();
	fixture.joinTheWifi(fixture.wifi.pendingRequestID ?? '');
	await expect(box.getByText('sample-annex에 연결됨', { exact: true })).toBeVisible({ timeout: 20000 });
});

test('a new admin password goes to the box only when both entries agree', async ({ page }) => {
	const fixture = await openHostPage(page);
	const box = officeBoxOn(page);
	await expect(box.getByText('아직 정하지 않았습니다.', { exact: true })).toBeVisible({ timeout: 20000 });

	await box.getByRole('button', { name: '관리자 비밀번호 바꾸기', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: '관리자 비밀번호 바꾸기', exact: true });
	await dialog.getByLabel('비밀번호', { exact: true }).fill('sample-admin-password');
	await dialog.getByLabel('비밀번호 확인', { exact: true }).fill('another-password');
	await dialog.getByRole('button', { name: '적용', exact: true }).click();
	await expect(dialog.getByText('두 비밀번호가 다릅니다.', { exact: true })).toBeVisible();
	expect(fixture.adminPassword.pendingSettingID).toBeNull();

	await dialog.getByLabel('비밀번호 확인', { exact: true }).fill('sample-admin-password');
	await dialog.getByRole('button', { name: '적용', exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect(box.getByText('박스에 적용하는 중…', { exact: true })).toBeVisible();
});

test('a waiting box is connected beside the first after its code and a question', async ({ page }) => {
	await openHostPage(page);
	const computers = blockNamed(page, '연결된 컴퓨터');

	await computers.getByRole('button', { name: /김미니 연결/ }).click({ timeout: 20000 });
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('tab', { name: 'Wi-Fi', selected: true })).toBeVisible();
	await expect(dialog.getByRole('tab', { name: '유선', exact: true })).toBeVisible();
	await dialog.getByRole('button', { name: '김미니 찾기', exact: true }).click();
	await expect(dialog.getByRole('button', { name: '다시 찾기', exact: true })).toBeVisible();
	await dialog.getByRole('button', { name: '연결하기 …e5f6', exact: true }).click();
	await dialog.getByLabel('연결 코드 …e5f6', { exact: true }).fill('ABCD-EFGH');
	await dialog.getByRole('button', { name: '연결 …e5f6', exact: true }).click();
	await expect(dialog.getByText('이 김미니를 예시 회사에 연결할까요?', { exact: true })).toBeVisible();
	await dialog.getByRole('button', { name: '취소', exact: true }).first().click();
	await dialog.getByRole('button', { name: '연결하기 …e5f6', exact: true }).click();
	await dialog.getByLabel('연결 코드 …e5f6', { exact: true }).fill('ABCD-EFGH');
	await dialog.getByRole('button', { name: '연결 …e5f6', exact: true }).click();
	await dialog.getByRole('button', { name: '추가로 연결', exact: true }).click();

	await expect(dialog).toBeHidden();
	await expect(computers.getByRole('group', { name: '…e5f6' }).getByText('준비 중', { exact: true })).toBeVisible();
	await expect(computers.getByRole('button', { name: '연결 해제 …c3d4', exact: true })).toBeVisible();
	await expect(computers.getByRole('button', { name: '연결 해제 …e5f6', exact: true })).toBeVisible();
});

test.describe('in English on a phone', () => {
	test.use({ locale: 'en-US', viewport: { width: 375, height: 667 } });

	test('the three answers to a second box each keep their whole label', async ({ page }) => {
		await openHostPage(page);
		await page.getByRole('button', { name: /Connect KimMini/ }).click({ timeout: 20000 });
		const dialog = page.getByRole('dialog');
		await dialog.getByRole('button', { name: 'Find KimMini', exact: true }).click();
		await dialog.getByRole('button', { name: /…e5f6/ }).click();
		await dialog.getByRole('textbox').fill('ABCD-EFGH');
		await dialog.getByRole('button', { name: /…e5f6/ }).click();

		for (const name of ['Cancel', 'Replace with this KimMini', 'Add it']) {
			const answer = dialog.getByRole('button', { name, exact: true }).first();
			await expect(answer).toBeVisible();
			expect(await answer.evaluate((button) => button.scrollWidth <= button.clientWidth)).toBe(true);
		}
	});
});

test('a Cloud Kim is created after a word on who can reach the company key, and removed', async ({ page }) => {
	const fixture = new HostPageFixture();
	fixture.boxes = { ...fixture.boxes, offersCloudKim: true };
	await openHostPage(page, fixture);
	const computers = blockNamed(page, '연결된 컴퓨터');
	await expect(computers.getByText('김구름', { exact: true })).toBeVisible({ timeout: 20000 });

	await computers.getByRole('button', { name: '만들기', exact: true }).click();
	const question = page.getByRole('alertdialog', { name: '김구름을 만들까요?', exact: true });
	await expect(question).toContainText('운영자가 기술적으로 이 키에 접근할 수 있습니다');
	await question.getByRole('button', { name: '만들기', exact: true }).click();

	const cloudKim = computers.getByRole('group', { name: '김구름 …h7i8', exact: true });
	await expect(cloudKim.getByText('준비 중', { exact: true })).toBeVisible();
	await expect(cloudKim.getByRole('button')).toHaveCount(1);
	await expect(computers.getByRole('button', { name: '만들기', exact: true })).toHaveCount(0);

	await cloudKim.getByRole('button', { name: '지우기 …h7i8', exact: true }).click();
	await page.getByRole('alertdialog', { name: '김구름을 지울까요?', exact: true }).getByRole('button', { name: '지우기', exact: true }).click();
	await expect(cloudKim).toHaveCount(0);
	await expect(computers.getByRole('button', { name: '만들기', exact: true })).toBeVisible();
});
