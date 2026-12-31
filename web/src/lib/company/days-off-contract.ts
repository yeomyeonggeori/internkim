import { z } from 'zod';

const dayOffSchema = z.strictObject({
	date: z.string(),
	name: z.string().describe("What the day is called, a national holiday in the country's own language."),
	englishName: z.string().describe('What a national holiday is called in English.').optional(),
	source: z.enum(['national', 'company']).describe('national for a public holiday of the country, company for one the company added.')
});

export const daysOffFields = {
	country: z.string().describe('The country whose public holidays were read.'),
	daysOff: z.array(dayOffSchema).describe('Each holiday in the period day by day, earliest first. Weekends are not listed.'),
	missesNationalHolidays: z.boolean().describe('True when the source of public holidays did not answer, so daysOff holds only what the company added.')
};

export type DayOff = z.infer<typeof dayOffSchema>;
export type DaysOff = { country: string; daysOff: DayOff[]; missesNationalHolidays: boolean };
