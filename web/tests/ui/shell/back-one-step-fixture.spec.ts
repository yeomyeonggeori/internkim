import { test } from '@playwright/test';
import { expectBackToTakeOneStep, phoneScreen } from './back-one-step';
import { prepareWorkspaceLoading, WorkspaceLoadingFixture } from './workspace-loading-fixture';

const category = { code: 'A', slug: 'overview', name: 'Company overview', nameKO: '회사 소개', parent: null, description: '' };

test.use({ ...phoneScreen, locale: 'ko-KR' });

test('from a data room folder the one back button and the swipe both return to its list, and only then to More', async ({ page }) => {
	await prepareWorkspaceLoading(page, new WorkspaceLoadingFixture());
	await page.route('**/api/v1/tools/dataroom_get/invoke', (route) =>
		route.fulfill({ json: { result: { categories: [category], fields: [], publicDocumentIDs: [], canManage: false } } })
	);
	await page.route('**/api/v1/tools/company_document_list/invoke', (route) => route.fulfill({ json: { result: { count: 0, documents: [] } } }));
	await page.route('**/api/v1/data-room/company', (route) => route.fulfill({ json: { profile: {}, metrics: [], records: [] } }));
	await expectBackToTakeOneStep(page, { path: '/example-co/data-room', opener: /회사 소개/ });
});
