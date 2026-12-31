import { z } from 'zod';

import { CapabilityAnsweredBy, CapabilityEstimatedLatency, CapabilityModelVisibility, CapabilitySideEffect } from './protocol';
import type { CapabilityToolDefinition } from './definition';
import { taskLabelVocabularySchema } from './labels';
import { describePersonHints } from './person-hint';
import { taskReportSchema } from '$lib/task/task-report-contract';

export const taskReportGetInputSchema = z.strictObject({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('Any day of the week to report, as YYYY-MM-DD. Omit it for this week.').optional(),
  personHints: z.array(z.string()).describe(`${describePersonHints('Whose scores to read')} Omit it for everyone. The team's figures always cover the whole company.`).optional(),
});

export const taskReportGetResultSchema = taskReportSchema.extend({
  registeredLabels: taskLabelVocabularySchema,
});

export const taskReportToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'task_report_get',
    namespace: 'task',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_task',
    policyResource: 'tool:task_report_get',
    description: "Get the task report for one week: each person's score with the distance they completed in the last five weeks and five months, what the company completed that week by day, type and business, and how the week and its month compare with the ones before. Distance is what a completed task's size is worth in kilometres, counted on the day the task ended and once for each person taking part. A task with work under it counts only through that work. sizes answers how many hours and kilometres each task size stands for.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: taskReportGetInputSchema,
    result: { schema: taskReportGetResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
];

export type TaskReportGetInput = z.infer<typeof taskReportGetInputSchema>;
export type TaskReportGetResult = z.infer<typeof taskReportGetResultSchema>;
