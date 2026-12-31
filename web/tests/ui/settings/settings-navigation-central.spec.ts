import { expect, test, type Page } from '@playwright/test';
import { exampleCompanySlug, member3Email } from '../support/central-test-utils';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { answerCommandWith, insideTheMacApp } from '../support/iphone-app';

test.describe.configure({ mode: 'serial', timeout: 60_000 });
test.use({ locale: 'ko-KR' });

const settingsPath = `/${exampleCompanySlug}/settings`;
const memberMenu = ['내 프로필', '로그인·보안', '알림', '메신저', '내 김인턴', '호스트'];
const administratorMenu = ['내 프로필', '로그인·보안', '알림', '메신저', '내 김인턴', '회사 정보', '구성원', '신고', '근태', '결제', '이름과 원칙', '스킬', '데이터 보호', '호스트'];
const cardsByEntry: { entry: string; cards: string[] }[] = [
	{ entry: '로그인·보안', cards: ['로그인 방법', '개인 액세스 토큰'] },
	{ entry: '알림', cards: ['이 기기', '받을 알림'] },
	{ entry: '메신저', cards: ['내 메신저 계정', '아카이브된 채널', '차단한 사람'] },
	{ entry: '내 김인턴', cards: ['나를 대하는 방식', '정기 보고', '목소리'] },
	{ entry: '회사 정보', cards: ['기본 정보', '회사 소개 공개 범위'] },
	{ entry: '구성원', cards: ['전체', '서클'] },
	{ entry: '이름과 원칙', cards: ['이름과 소개', '일하는 원칙', '변경 이력'] },
	{ entry: '스킬', cards: ['스스로 배우기', '배운 절차', '설치된 스킬'] },
	{ entry: '데이터 보호', cards: ['AI 업체의 데이터 처리', '모델에 보내지 않는 내용'] },
	{ entry: '호스트', cards: ['연결된 컴퓨터', '버전', '첫 대화'] }
];

function settingsMenu(page: Page) {
	return page.getByRole('navigation', { name: '설정', exact: true });
}

function cardTitles(page: Page) {
	return page.getByRole('main').locator('[data-slot="card-title"], section h2');
}

test('a member sees their own settings and the host, and nothing of the company', async ({ page }) => {
	await signInToTheCentralPlane(page, settingsPath, member3Email);
	await expect(page).toHaveURL(new RegExp(`${settingsPath}/profile$`), { timeout: 20000 });
	await expect(settingsMenu(page).getByRole('link')).toHaveText(memberMenu, { timeout: 20000 });
	await expect(settingsMenu(page).getByText('내 설정', { exact: true })).toBeVisible();
	await expect(settingsMenu(page).getByText('회사', { exact: true })).toHaveCount(0);
	await settingsMenu(page).getByRole('link', { name: '호스트', exact: true }).click();
	await expect(page).toHaveURL(new RegExp(`${settingsPath}/host$`));
	await expect(page.getByRole('heading', { level: 1, name: '호스트' })).toBeVisible();
});

test('a member who opens an administrator page is sent back to settings', async ({ page }) => {
	await signInToTheCentralPlane(page, `${settingsPath}/members`, member3Email);
	await expect(page).toHaveURL(new RegExp(`${settingsPath}/profile$`), { timeout: 20000 });
	await expect(page.getByRole('button', { name: '구성원 초대', exact: true })).toHaveCount(0);
});

test('the developer and usage addresses open the pages that hold their cards', async ({ page }) => {
	await signInToTheCentralPlane(page, `${settingsPath}/developer`, member3Email);
	await expect(page).toHaveURL(new RegExp(`${settingsPath}/security$`), { timeout: 20000 });
	await expect(page.getByText('개인 액세스 토큰', { exact: true })).toBeVisible();
	await page.goto(`${settingsPath}/usage`);
	await expect(page).toHaveURL(new RegExp(`${settingsPath}/my-agent$`), { timeout: 20000 });
	await expect(page.getByRole('heading', { level: 1, name: '내 김인턴' })).toBeVisible();
});

test('a section read ahead on entering settings opens without waiting for its request', async ({ page }) => {
	const tokensReadAhead = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/v1/tools/person_token_list/invoke', { timeout: 20000 });
	await signInToTheCentralPlane(page, settingsPath, member3Email);
	await expect(page).toHaveURL(new RegExp(`${settingsPath}/profile$`), { timeout: 20000 });
	await tokensReadAhead;

	await page.route('**/api/v1/tools/person_token_list/invoke', () => {});
	await settingsMenu(page).getByRole('link', { name: '로그인·보안', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: '로그인·보안' })).toBeVisible();
	await expect(page.getByText('아직 만든 토큰이 없습니다.', { exact: true })).toBeVisible();
	await expect(page.getByRole('status', { name: '개인 액세스 토큰', exact: true })).toHaveCount(0);
});

test('on a phone settings is a list, an entry opens its page, and back returns to the list', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signInToTheCentralPlane(page, settingsPath, member3Email);
	const list = page.getByRole('main').getByRole('navigation', { name: '설정', exact: true });
	await expect(list.getByRole('link')).toHaveText(memberMenu, { timeout: 20000 });
	await expect(page).toHaveURL(new RegExp(`${settingsPath}$`));

	await list.getByRole('link', { name: '알림', exact: true }).click();
	await expect(page).toHaveURL(new RegExp(`${settingsPath}/notifications$`));
	await expect(page.getByRole('heading', { level: 1, name: '알림' })).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL(new RegExp(`${settingsPath}$`));
	await expect(list.getByRole('link', { name: '알림', exact: true })).toBeVisible();

	await list.getByRole('link', { name: '로그인·보안', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: '로그인·보안' })).toBeVisible();
	await page.getByRole('link', { name: '뒤로', exact: true }).click();
	await expect(page).toHaveURL(new RegExp(`${settingsPath}$`));
	await expect(list.getByRole('link', { name: '로그인·보안', exact: true })).toBeVisible();
});

test('an administrator sees their own settings, the company and Intern Kim as three groups', async ({ page }) => {
	await signInToTheCentralPlane(page, settingsPath);
	await expect(page).toHaveURL(new RegExp(`${settingsPath}/profile$`), { timeout: 20000 });
	await expect(settingsMenu(page).getByRole('link')).toHaveText(administratorMenu, { timeout: 20000 });
	for (const group of ['내 설정', '회사', '김인턴']) await expect(settingsMenu(page).getByText(group, { exact: true })).toBeVisible();
	await settingsMenu(page).getByRole('link', { name: '호스트', exact: true }).click();
	await expect(page.getByRole('heading', { level: 2, name: '연결된 컴퓨터', exact: true })).toBeVisible({ timeout: 20000 });
	await expect(page.getByRole('heading', { level: 2, name: '첫 대화', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: '메신저 열기', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: '김인턴 시작하기' })).toHaveCount(0);
});

test('a menu entry opens the page that holds its cards', async ({ page }) => {
	await signInToTheCentralPlane(page, settingsPath);
	for (const { entry, cards } of cardsByEntry) {
		await settingsMenu(page).getByRole('link', { name: entry, exact: true }).click({ timeout: 20000 });
		await expect(page.getByRole('heading', { level: 1, name: entry, exact: true })).toBeVisible();
		await expect(cardTitles(page)).toHaveText(cards);
	}
});

test('in the Mac app the switch for this computer is with my Intern Kim and not with notifications', async ({ page }) => {
	await insideTheMacApp(page);
	await answerCommandWith(page, 'plugin:desktop-control|state', { is_allowed: false, permissions: null, runs: [] });
	await signInToTheCentralPlane(page, `${settingsPath}/my-agent`, member3Email);
	await expect(page.getByRole('switch', { name: '김인턴이 이 컴퓨터를 쓰게 하기' })).toBeVisible({ timeout: 20000 });
	await settingsMenu(page).getByRole('link', { name: '알림', exact: true }).click();
	await expect(cardTitles(page).filter({ hasText: '받을 알림' })).toBeVisible();
	await expect(page.getByRole('switch', { name: '김인턴이 이 컴퓨터를 쓰게 하기' })).toHaveCount(0);
});

test('a member who has chosen nothing is told of their own team\'s finished work and everyone\'s clock', async ({ page }) => {
	await signInToTheCentralPlane(page, `${settingsPath}/notifications`, member3Email);
	await expect(page.getByRole('heading', { level: 1, name: '알림' })).toBeVisible({ timeout: 20000 });
	await expect(page.getByRole('main').getByLabel('업무', { exact: true })).toHaveText('내 팀', { timeout: 20000 });
	await expect(page.getByRole('main').getByLabel('근태', { exact: true })).toHaveText('전체');
});
