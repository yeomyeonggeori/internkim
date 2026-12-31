import type { Page } from '@playwright/test';
import type { DayOff } from '../../../src/lib/company/days-off-contract';

export async function answerDaysOff(page: Page, daysOff: DayOff[] = []): Promise<void> {
	await page.route('**/api/v1/tools/company_holiday_list/invoke', (route) =>
		route.fulfill({ json: { result: { count: 0, year: null, holidays: [], country: 'KR', daysOff, missesNationalHolidays: false } } })
	);
}
