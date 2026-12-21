import { z } from 'zod';

export const reportReasons = ['abuse', 'sexual', 'dangerous', 'other'] as const;
export const reportedKinds = ['message', 'agent', 'member'] as const;
export const reportResolutions = ['removed', 'dismissed'] as const;
export const reportDecisions = [...reportResolutions, 'acknowledged'] as const;
export const reportStatuses = ['pending', 'resolved'] as const;

export const reportCommentMaximumLength = 1000;
export const reportedMessageTextMaximumLength = 8000;

export const alreadyReportedCode = 'already_reported';
export const resolutionDoesNotFitCode = 'resolution_does_not_fit';
export const reportNotPendingCode = 'report_not_pending';
export const memberCannotBeBlockedCode = 'member_cannot_be_blocked';
export const messageNotRemovedCode = 'message_not_removed';
export const messageCannotBeRemovedCode = 'message_cannot_be_removed';
export const reportedMessageNotFoundCode = 'reported_message_not_found';
export const reportedMessageUnreachableCode = 'reported_message_unreachable';

export const reportedPersonSchema = z.strictObject({
	memberID: z.string(),
	name: z.string()
});

export const messageReportSchema = z.strictObject({
	id: z.string(),
	reportedKind: z.enum(reportedKinds),
	reason: z.enum(reportReasons),
	comment: z.string().nullable(),
	messageText: z.string().nullable(),
	conversationID: z.string(),
	messageID: z.string().nullable(),
	reportedAt: z.string(),
	reporter: reportedPersonSchema,
	reported: reportedPersonSchema.nullable(),
	resolution: z.enum(reportResolutions).nullable(),
	resolvedAt: z.string().nullable(),
	resolvedBy: reportedPersonSchema.nullable()
});

export const blockedMemberSchema = z.strictObject({
	memberID: z.string(),
	name: z.string(),
	blockedAt: z.string()
});

export type ReportReason = (typeof reportReasons)[number];
export type ReportedKind = (typeof reportedKinds)[number];
export type ReportResolution = (typeof reportResolutions)[number];
export type ReportDecision = (typeof reportDecisions)[number];
export type ReportStatus = (typeof reportStatuses)[number];
export type ReportedPerson = z.infer<typeof reportedPersonSchema>;
export type MessageReport = z.infer<typeof messageReportSchema>;
export type BlockedMember = z.infer<typeof blockedMemberSchema>;
