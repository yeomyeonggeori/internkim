import { expect, test, type Page, type Route } from '@playwright/test';

test.use({ locale: 'en-US' });

const userDocument = {
	schemaVersion: 1,
	callMe: 'Sample',
	morningBriefing: { enabled: true, time: '11:00' }
};

async function mockSettingsPage(page: Page, userResponse: (route: Route, requestNumber: number) => Promise<void>, adminResponse?: (route: Route) => Promise<void>): Promise<void> {
	await page.route('**/auth/session**', (route) =>
		route.fulfill({ json: { authenticated: true, email: 'sample@example.com' } })
	);
	await page.route('**/admin/api/session', (route) =>
		adminResponse ? adminResponse(route) : route.fulfill({ json: { email: 'sample@example.com', isAdmin: false, role: 'member', isClaimed: true } })
	);
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'en' } }));
	await page.route('**/admin/api/workspace-settings', (route) =>
		route.fulfill({ json: { timeZone: 'Asia/Seoul', language: 'en' } })
	);

	let requestNumber = 0;
	await page.route('**/persona/api/user', (route) => {
		requestNumber += 1;
		return userResponse(route, requestNumber);
	});
	await page.route('**/persona/api/identity', (route) =>
		route.fulfill({ json: { schemaVersion: 1, names: ['Intern Kim'] } })
	);
	await page.goto('/settings/my-agent/');
}

function personalSettings(page: Page) {
	return page.getByRole('form', { name: 'How Intern Kim works with me' });
}

test('resolving the admin role keeps what a member has typed in general settings', async ({ page }) => {
	let releaseRole = () => {};
	const roleReady = new Promise<void>((resolve) => { releaseRole = resolve; });
	await mockSettingsPage(page, async (route) => {
		await route.fulfill({ json: userDocument });
	}, async (route) => {
		await roleReady;
		await route.fulfill({ json: { email: 'sample@example.com', isAdmin: true, role: 'admin', isClaimed: true } });
	});
	const settings = personalSettings(page);
	await expect(settings.getByLabel('What to call me')).toHaveValue('Sample');
	await settings.getByLabel('What to call me').fill('Unsaved edit');
	releaseRole();
	await expect(page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Members' })).toBeVisible();
	await expect(settings.getByLabel('What to call me')).toHaveValue('Unsaved edit');
});

test('explicit retry recovers personal settings without showing defaults after failure', async ({ page }) => {
	await mockSettingsPage(page, async (route, requestNumber) => {
		if (requestNumber === 1) {
			await route.fulfill({ status: 503, body: 'unavailable' });
			return;
		}
		await route.fulfill({ json: userDocument });
	});

	const settings = personalSettings(page);
	await expect(settings.getByText('Could not load your settings.')).toBeVisible();
	await expect(settings.getByRole('button', { name: 'Try again' })).toBeVisible();
	await expect(settings.getByLabel('What to call me')).toHaveCount(0);
	await expect(settings.getByLabel('Time to receive it')).toHaveCount(0);

	await settings.getByRole('button', { name: 'Try again' }).click();
	await expect(settings.getByLabel('What to call me')).toHaveValue('Sample');
	await expect(settings.getByRole('group', { name: 'Morning briefing' }).getByLabel('Time to receive it')).toHaveValue('11:00');
});

