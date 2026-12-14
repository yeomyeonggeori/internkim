import type { Page } from '@playwright/test';

export async function answerThatTheMemberConsented(page: Page): Promise<void> {
	await page.route('**/api/v1/tools/person_consent_get/invoke', (route) =>
		route.fulfill({ json: { result: { hasConsented: true, consentedAt: '2026-01-01T00:00:00.000Z' } } })
	);
}
