import { z } from 'zod';

export const scheduleKinds = ['once', 'interval', 'cron'] as const;
export const scheduleStatuses = ['active', 'failed', 'expired'] as const;
export const repeatPolicies = ['finite', 'unbounded'] as const;

const momentSchema = z.string().meta({ format: 'date-time' });

export const listedScheduleSchema = z.object({
	scheduleID: z.string().min(1),
	taskInstruction: z.string().min(1).regex(/\S/),
	description: z.string().optional(),
	cadence: z.string(),
	kind: z.enum(scheduleKinds).optional(),
	cronExpression: z.string().optional(),
	intervalSecond: z.int().optional(),
	runAt: momentSchema.optional(),
	timeZone: z.string().optional(),
	status: z.enum(scheduleStatuses),
	nextRunAt: momentSchema.optional().describe('Absent when the schedule has ended.'),
	lastRunAt: momentSchema.optional(),
	expiresAt: momentSchema.optional(),
	maxRunCount: z.int().optional(),
	completedRunCount: z.int().optional(),
	failureCount: z.int().optional()
});

export type ScheduleKind = (typeof scheduleKinds)[number];
export type RepeatPolicy = (typeof repeatPolicies)[number];
export type ListedSchedule = z.infer<typeof listedScheduleSchema>;
