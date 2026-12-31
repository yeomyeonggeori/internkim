import { z } from 'zod';
import { scorePeriodCount } from './task-scores';

const distanceSchema = z.number().int().describe('Distance completed, in kilometres.');

const cumulativeDistancesSchema = z.array(z.number().int());

const labelledDistancesSchema = z.array(z.strictObject({
	name: z.string().describe('The registered label, or an empty string for work carrying none.'),
	distanceKm: distanceSchema
}));

const taskReportTrendSchema = z.strictObject({
	currentKm: cumulativeDistancesSchema.describe('Distance completed by the end of each day so far, first day first.'),
	previousKm: cumulativeDistancesSchema.describe('The same running total for the period before it.')
});

const taskReportPersonSchema = z.strictObject({
	personID: z.string(),
	name: z.string(),
	score: z.number().int().describe("Halfway between weeklyScore and monthlyScore. 100 is the person's own steady pace; work completed recently raises it."),
	weeklyScore: z.number().int(),
	monthlyScore: z.number().int(),
	weeklyDistancesKm: z.array(z.number().int()).length(scorePeriodCount).describe('Distance completed in the week reported and in each week before it.'),
	monthlyDistancesKm: z.array(z.number().int()).length(scorePeriodCount).describe('Distance completed in the month that week starts in and in each month before it.')
});

export const taskSizeDefinitionSchema = z.strictObject({
	name: z.string(),
	distanceKm: z.number().int(),
	maxHours: z.number().int().describe('The most hours work of this size is expected to take.'),
	score: z.number().int(),
	developmentExample: z.string(),
	otherExample: z.string(),
	note: z.string()
});

export const taskReportSchema = z.strictObject({
	weekCode: z.string(),
	weekStart: z.string().describe('Monday of the week reported, as YYYY-MM-DD.'),
	weekEnd: z.string(),
	averageScore: z.number().int().describe('Average score of everyone in the company who has one above zero.'),
	people: z.array(taskReportPersonSchema).describe('Highest score first.'),
	days: z.array(z.strictObject({
		date: z.string(),
		distanceKm: distanceSchema,
		types: labelledDistancesSchema
	})).length(7),
	businesses: labelledDistancesSchema,
	weeklyTrend: taskReportTrendSchema.describe('This week against the one before it.'),
	monthlyTrend: taskReportTrendSchema.describe('The month the week starts in against the one before it.'),
	sizes: z.array(taskSizeDefinitionSchema).describe('What each task size is worth.')
});

export type TaskReport = z.infer<typeof taskReportSchema>;
export type TaskReportPerson = z.infer<typeof taskReportPersonSchema>;
export type LabelledDistances = z.infer<typeof labelledDistancesSchema>;
export type TaskReportTrend = z.infer<typeof taskReportTrendSchema>;
