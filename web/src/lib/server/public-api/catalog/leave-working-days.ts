import { z } from 'zod';

import { CapabilityAnsweredBy, CapabilityEstimatedLatency, CapabilityModelVisibility, CapabilitySideEffect } from './protocol';
import type { CapabilityToolDefinition } from './definition';

export const leaveWorkingDaysGetInputSchema = z.strictObject({
  from: z.string().describe('First day of the leave, as YYYY-MM-DD.'),
  to: z.string().describe('Last day of the leave, itself counted, as YYYY-MM-DD.'),
});

export const leaveWorkingDaysGetResultSchema = z.strictObject({
  days: z.number().int().describe('How many days of entitlement a whole-day leave over these dates consumes. leave_request refuses one that consumes none.'),
  workingDates: z.array(z.string()),
  excludedDates: z.array(z.strictObject({
    date: z.string(),
    reason: z.enum(['holiday', 'nonWorkingDay']),
  })).describe('The dates that consume nothing, each a holiday or a day of the week the company does not work.'),
});

export const leaveWorkingDaysToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'leave_working_days_get',
    namespace: 'leave',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_leave',
    policyResource: 'tool:leave_working_days_get',
    description: 'Get how many working days a leave between two dates would consume, before leave_request files it, and which dates it leaves out as holidays or days off. Nothing is filed. It counts whole days: part of a day consumes the 0.5 or 0.25 it is filed as.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: leaveWorkingDaysGetInputSchema,
    result: { schema: leaveWorkingDaysGetResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
];

export type LeaveWorkingDaysGetInput = z.infer<typeof leaveWorkingDaysGetInputSchema>;
export type LeaveWorkingDaysGetResult = z.infer<typeof leaveWorkingDaysGetResultSchema>;
