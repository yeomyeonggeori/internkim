import { z } from 'zod';

import { CapabilityAnsweredBy, CapabilityEstimatedLatency, CapabilitySideEffect } from './protocol';
import type { CapabilityToolDefinition } from './definition';
import { listCursorSchema, listLimitSchema, listNextCursorSchema, listTotalCountSchema } from './list-page';
import { describePersonHints } from './person-hint';
import { WorkspaceTaskScope } from './workspace-task';
import { attendanceWorkModes } from '$lib/attendance/work-mode';

export const attendanceWorkStatusGetInputSchema = z.strictObject({
  period: z.enum(['day', 'week', 'month']).describe('How long a stretch to add up. A week runs Monday to Sunday.'),
  date: z.string().describe('Any day of that period, as YYYY-MM-DD. Omit it for the one today falls in.').optional(),
  personHints: z.array(z.string()).describe(`${describePersonHints('Whose hours to read')} Omit it for the requester.`).optional(),
  scope: z.enum(WorkspaceTaskScope).describe('all for everyone in the company, in place of personHints.').optional(),
  includeDays: z.boolean().describe('true to answer each day of the period too.').optional(),
  limit: listLimitSchema('people').optional(),
  cursor: listCursorSchema('attendance_work_status_get').optional(),
});

const workedMinutesSchema = z.strictObject({
  targetMinutes: z.number().int().describe('What the company\'s work hours ask for, less approved leave. 0 on a day off, a holiday, and under autonomous work.'),
  workedMinutes: z.number().int().describe('Time between each clock-in and its clock-out, breaks taken out.'),
  openShiftMinutes: z.number().int().describe('Time since a clock-in of today that has no clock-out yet. workedMinutes does not hold it; the figures below count it.'),
  leaveMinutes: z.number().int(),
  remainingMinutes: z.number().int().describe('What is left to reach the target.'),
  overtimeMinutes: z.number().int().describe('What was worked beyond the target.'),
  nightMinutes: z.number().int(),
});

const workedDaySchema = workedMinutesSchema.extend({
  date: z.string(),
  isWorkingDay: z.boolean().describe('false on a holiday and on a day of the week the company does not work.'),
  isOnLeave: z.boolean(),
  isLate: z.boolean(),
  leftEarly: z.boolean(),
  missedCoreTime: z.boolean(),
  needsReview: z.boolean().describe('true when a clock-in or clock-out is missing, or work overlaps leave, so the figures may be short.'),
});

const workedPersonSchema = workedMinutesSchema.extend({
  personID: z.string(),
  person: z.string(),
  workMode: z.enum(attendanceWorkModes),
  isWorking: z.boolean().describe('true while a clock-in of the period is still open.'),
  lateDayCount: z.number().int(),
  leftEarlyDayCount: z.number().int(),
  missedCoreTimeDayCount: z.number().int(),
  needsReviewDayCount: z.number().int(),
  days: z.array(workedDaySchema).optional(),
});

export const attendanceWorkStatusGetResultSchema = z.strictObject({
  period: z.enum(['day', 'week', 'month']),
  periodStart: z.string(),
  periodEnd: z.string(),
  people: z.array(workedPersonSchema),
  count: z.number().int(),
  totalCount: listTotalCountSchema('people'),
  nextCursor: listNextCursorSchema('people').optional(),
});

export const attendanceWorkStatusToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'attendance_work_status_get',
    namespace: 'attendance',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_attendance',
    policyResource: 'tool:attendance_work_status_get',
    description: "Get the attendance work status of the requester or a colleague over a day, a week or a month: hours worked against the company's work hours, what is left, overtime, night work, and the days they were late or left early. Use this instead of adding up attendance_list. A colleague's is refused to anyone but an administrator when the company keeps the team view to administrators.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: attendanceWorkStatusGetInputSchema,
    result: { schema: attendanceWorkStatusGetResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
];

export type AttendanceWorkStatusGetInput = z.infer<typeof attendanceWorkStatusGetInputSchema>;
export type AttendanceWorkStatusGetResult = z.infer<typeof attendanceWorkStatusGetResultSchema>;
export type WorkedDay = z.infer<typeof workedDaySchema>;
export type WorkedPerson = z.infer<typeof workedPersonSchema>;
