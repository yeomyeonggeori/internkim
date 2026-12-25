import { expect, test } from '@playwright/test';
import { prepareWorkspaceLoading, WorkspaceLoadingFixture } from '../shell/workspace-loading-fixture';

test.use({ locale: 'ko-KR' });

const circleListTool = 'circle_list';
const category = { code: 'A', slug: 'company-overview', name: 'Company overview', nameKO: '회사 소개', parent: null, description: '' };
const circle = { id: 'product', name: '제품', isDefault: false, readableCategories: ['A'], memberIDs: ['person-1'], channelName: null, channelID: null };

class CirclesFixture extends WorkspaceLoadingFixture {
	override tool(name: string, input: Record<string, unknown>): unknown {
		if (name === circleListTool) return { circles: [circle] };
		if (name === 'dataroom_get') return { categories: [category], fields: [], publicDocumentIDs: [], canManage: true };
		return super.tool(name, input);
	}
}

test('circles remembered from an earlier visit cannot be changed until this visit has read them', async ({ page }) => {
	const fixture = new CirclesFixture();
	await prepareWorkspaceLoading(page, fixture);
	await page.goto('/example-co/settings/members');
	const member = page.getByRole('region', { name: '전체', exact: true }).getByRole('row').filter({ hasText: 'member1@example.com' });
	const editCircle = page.getByRole('button', { name: '제품 편집', exact: true });
	await expect(member.getByText('제품', { exact: true })).toBeVisible({ timeout: 20000 });
	await expect(editCircle).toBeEnabled();

	fixture.hold(circleListTool);
	const settingsMenu = page.getByRole('navigation', { name: '설정', exact: true });
	await settingsMenu.getByRole('link', { name: '알림', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: '알림', exact: true })).toBeVisible();
	await settingsMenu.getByRole('link', { name: '구성원', exact: true }).click();
	await expect.poll(() => fixture.requested.has(circleListTool)).toBe(true);
	await expect(member.getByText('제품', { exact: true })).toBeVisible();
	await expect(editCircle).toBeDisabled();

	await member.getByRole('button', { name: '박예시 작업', exact: true }).click();
	const chooseCircles = page.getByRole('menuitem', { name: '서클 선택', exact: true });
	await expect(chooseCircles).toBeDisabled();
	fixture.release(circleListTool);
	await chooseCircles.click();
	const dialog = page.getByRole('dialog', { name: '박예시 님의 서클 선택', exact: true });
	await expect(dialog.getByRole('button', { name: '제품', exact: true })).toHaveAttribute('aria-pressed', 'true');
});
