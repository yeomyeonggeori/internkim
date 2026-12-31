import type { DayOff, DaysOff } from '$lib/company/days-off-contract';
import { holidayDatesBetween } from '$lib/attendance/company-holiday-dates';
import { companyDaysOff, inDateOrder, nationalDaysOff } from '$lib/server/calendar/holidays';
import { nagerDateProvider } from '$lib/server/national-holidays';
import { isPlainDay, shiftDay } from '$lib/time';
import { InputRefused, ServiceUnanswered } from '../refusal';
import type { RecordCompany } from './company';

const nationalHolidays = nagerDateProvider();
const longestPeriodInDays = 3 * 366;

export type PeriodOfDays = { firstDay: string; lastDay: string };

export type StoredHoliday = {
	id: string;
	title: string;
	date: string;
	recursAnnually: boolean;
	createdAt?: string;
	updatedAt?: string;
};

export function holidaysHeld(rules: Record<string, unknown> | null): StoredHoliday[] {
	const held = rules?.companyHolidays;
	if (!Array.isArray(held)) return [];
	return held.filter((holiday): holiday is StoredHoliday => isStoredHoliday(holiday));
}

function isStoredHoliday(value: unknown): boolean {
	if (typeof value !== 'object' || value === null) return false;
	const holiday = value as Record<string, unknown>;
	return typeof holiday.id === 'string' && typeof holiday.title === 'string' && typeof holiday.date === 'string';
}

export function holidaysIn(held: StoredHoliday[], { firstDay, lastDay }: PeriodOfDays): StoredHoliday[] {
	return held.filter((holiday) => holidayDatesBetween(holiday, firstDay, shiftDay(lastDay, 1)).length > 0);
}

export function periodAsked(from: string | undefined, to: string | undefined): PeriodOfDays | null {
	if (from === undefined && to === undefined) return null;
	if (from === undefined || to === undefined) throw new InputRefused('a period names both from and to');
	return periodBetween(from, to);
}

export function periodBetween(from: string, to: string): PeriodOfDays {
	if (!isPlainDay(from) || !isPlainDay(to)) throw new InputRefused('from and to are calendar dates (YYYY-MM-DD)');
	if (from > to) throw new InputRefused('a period must not end before it begins');
	if (shiftDay(from, longestPeriodInDays) < to) throw new InputRefused('a period covers at most three years');
	return { firstDay: from, lastDay: to };
}

export async function holidayDatesOf(company: RecordCompany, period: PeriodOfDays): Promise<Set<string>> {
	const { daysOff, missesNationalHolidays } = await daysOffOf(company, period);
	if (missesNationalHolidays) {
		throw new ServiceUnanswered('the source of public holidays did not answer', 'public_holidays_unavailable');
	}
	return new Set(daysOff.map((day) => day.date));
}

export async function daysOffOf(company: RecordCompany, period: PeriodOfDays): Promise<DaysOff> {
	const national = await nationalDaysOffIn(company, period).catch((failure: unknown) => {
		console.warn('holidays.national_unread', { country: company.country, failure });
		return null;
	});
	return {
		country: company.country,
		daysOff: inDateOrder([...(national ?? []), ...companyDaysOffIn(company, period)]),
		missesNationalHolidays: national === null
	};
}

function nationalDaysOffIn(company: RecordCompany, { firstDay, lastDay }: PeriodOfDays): Promise<DayOff[]> {
	return nationalDaysOff(nationalHolidays, company.country, firstDay, shiftDay(lastDay, 1));
}

function companyDaysOffIn(company: RecordCompany, { firstDay, lastDay }: PeriodOfDays): DayOff[] {
	return companyDaysOff(holidaysHeld(company.rules), firstDay, shiftDay(lastDay, 1));
}
