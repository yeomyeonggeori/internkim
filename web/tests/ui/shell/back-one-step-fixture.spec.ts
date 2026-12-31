import { test } from '@playwright/test';
import { expectBackToTakeOneStep, phoneScreen } from './back-one-step';
import { prepareWorkspaceLoading, WorkspaceLoadingFixture } from './workspace-loading-fixture';

const categories = [...Array.from({ length: 20 }, (_, index) => `폴더 ${index + 1}`), '회사 소개'].map((name, index) => ({
	code: String.fromCharCode(65 + index), slug: `folder-${index}`, name, nameKO: name, parent: null, description: ''
}));

test.use({ viewport: phoneScreen.viewport, locale: 'ko-KR' });

test('from a data room folder the one back button and the swipe both return to its place in the list, and only then to More', async ({ page }) => {
	await prepareWorkspaceLoading(page, new WorkspaceLoadingFixture());
	await page.route('**/api/v1/tools/dataroom_get/invoke', (route) =>
		route.fulfill({ json: { result: { categories, fields: [], publicDocumentIDs: [], canManage: false } } })
	);
	await page.route('**/api/v1/tools/company_document_list/invoke', (route) => route.fulfill({ json: { result: { count: 0, documents: [] } } }));
	await page.route('**/api/v1/tools/dataroom_company_get/invoke', (route) =>
		route.fulfill({ json: { result: { profile: {}, metrics: [], records: [] } } })
	);
	await expectBackToTakeOneStep(page, { path: '/example-co/data-room', opener: /회사 소개/ });
});
