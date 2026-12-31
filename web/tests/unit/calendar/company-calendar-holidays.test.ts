import { describe, expect, test } from 'bun:test';
import { calendarHolidayOf } from '../../../src/lib/calendar/holiday';
import type { DayOff } from '../../../src/lib/company/days-off-contract';
import { companyDaysOff, inDateOrder, nationalDaysOff, type CompanyHolidayRecord } from '../../../src/lib/server/calendar/holidays';
import type { NationalHoliday, NationalHolidayProvider } from '../../../src/lib/server/national-holidays';

function providerOf(byYear: Record<number, NationalHoliday[]>): NationalHolidayProvider {
	return { holidays: async (_countryCode, year) => byYear[year] ?? [] };
}

const newYear: NationalHoliday = { date: '2026-01-01', localName: '새해', name: "New Year's Day" };
const nextNewYear: NationalHoliday = { ...newYear, date: '2027-01-01' };

describe('a holiday on the calendar', () => {
	const national: DayOff = { date: '2026-01-01', name: '새해', englishName: "New Year's Day", source: 'national' };

	test('is named in Korean for a Korean holiday read in Korean, and in English otherwise', () => {
		expect(calendarHolidayOf(national, 'KR', 'ko').title).toBe('새해');
		expect(calendarHolidayOf(national, 'KR', 'en').title).toBe("New Year's Day");
		expect(calendarHolidayOf({ ...national, name: '元日' }, 'JP', 'ko').title).toBe("New Year's Day");
	});

	test('keeps the name the company gave its own day in either language', () => {
		const founding: DayOff = { date: '2026-05-04', name: '창립기념일', source: 'company' };

		expect(calendarHolidayOf(founding, 'KR', 'en')).toMatchObject({
			id: 'holiday:company:2026-05-04:창립기념일', title: '창립기념일', source: 'company', readOnly: true
		});
	});
});

describe('the days a company added', () => {
	const founding: CompanyHolidayRecord = { title: '창립기념일', date: '2020-05-04', recursAnnually: true };
	const workshop: CompanyHolidayRecord = { title: '워크숍', date: '2026-09-18', recursAnnually: false };

	test('repeat every year the range touches when they recur', () => {
		expect(companyDaysOff([founding], '2025-12-01', '2027-06-01')).toEqual([
			{ date: '2026-05-04', name: '창립기념일', source: 'company' },
			{ date: '2027-05-04', name: '창립기념일', source: 'company' }
		]);
	});

	test('stay out of a range they do not fall in', () => {
		expect(companyDaysOff([workshop], '2026-01-01', '2026-09-01')).toEqual([]);
		expect(companyDaysOff([workshop], '2026-09-01', '2026-10-01')).toHaveLength(1);
	});

	test('hold the end of the range open', () => {
		expect(companyDaysOff([workshop], '2026-09-18', '2026-09-19')).toHaveLength(1);
		expect(companyDaysOff([workshop], '2026-09-17', '2026-09-18')).toEqual([]);
	});

	test('give a leap day no occurrence in a year that has none', () => {
		const leapDay: CompanyHolidayRecord = { title: '윤일', date: '2024-02-29', recursAnnually: true };

		expect(companyDaysOff([leapDay], '2025-01-01', '2029-01-01').map((day) => day.date)).toEqual(['2028-02-29']);
	});

	test('leave out a record whose date is not a date', () => {
		expect(companyDaysOff([{ title: '언젠가', date: 'someday', recursAnnually: false }], '2026-01-01', '2027-01-01')).toEqual([]);
	});
});

describe('the public holidays of a country', () => {
	test('are read for every year the range touches and kept only inside it', async () => {
		const daysOff = await nationalDaysOff(providerOf({ 2026: [newYear], 2027: [nextNewYear] }), 'kr', '2026-06-01', '2027-06-01');

		expect(daysOff).toEqual([{ date: '2027-01-01', name: '새해', englishName: "New Year's Day", source: 'national' }]);
	});

	test('take whichever name the source gave', async () => {
		const [onlyEnglish, onlyLocal] = await nationalDaysOff(providerOf({
			2026: [{ date: '2026-01-01', localName: '', name: 'Only English' }, { date: '2026-01-02', localName: 'Only Local', name: '' }]
		}), 'KR', '2026-01-01', '2026-02-01');

		expect(onlyEnglish).toMatchObject({ name: 'Only English', englishName: 'Only English' });
		expect(onlyLocal).toEqual({ date: '2026-01-02', name: 'Only Local', source: 'national' });
	});
});

test('days off read as one list in date then name order', () => {
	const daysOff: DayOff[] = [
		{ date: '2026-05-04', name: '창립기념일', source: 'company' },
		{ date: '2026-01-01', name: '신정', source: 'national' },
		{ date: '2026-01-01', name: '새해', source: 'company' }
	];

	expect(inDateOrder(daysOff).map((day) => day.name)).toEqual(['새해', '신정', '창립기념일']);
});
