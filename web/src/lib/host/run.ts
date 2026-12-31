import { z } from 'zod';
import { publicAPIPermissions } from '$lib/public-api-permission';

export const runStatuses = [
	'planned',
	'running',
	'waiting_user_input',
	'waiting_approval',
	'blocked',
	'interrupted',
	'completed',
	'failed',
	'cancelled'
] as const;

export const runToolCallStatuses = ['running', 'succeeded', 'failed', 'cancelled'] as const;

export const runDecisions = ['approve', 'reject'] as const;

export const runContentStates = ['requested', 'shared', 'declined'] as const;

const timestampSchema = z.iso.datetime({ offset: true });

const heldCallSchema = z.object({
	holdID: z.string().describe('Names this held call. host_run_approve takes it, so that an answer reaches the call it was given for.'),
	toolName: z.string().describe('The tool that runs if the call is approved.'),
	question: z.string().describe('What the agent asked the person, in the words it used.'),
	permission: z.enum(publicAPIPermissions).describe('The permission a token needs to approve or reject the call.'),
	offersChoices: z
		.boolean()
		.describe('True when the question offers options to pick from. Picking one happens in the messenger; from here the call can only be rejected.')
});

const runSchema = z.object({
	taskRunID: z.string(),
	status: z
		.enum(runStatuses)
		.describe('waiting_approval waits on heldCall, waiting_user_input on an answer in the conversation. completed, failed, cancelled and blocked have ended.'),
	requesterPersonID: z.string().describe('The person who asked for the run.'),
	requesterDisplayName: z.string().optional(),
	originConversationID: z.string().optional().describe('The messenger conversation the run was asked in.'),
	originReplyTargetID: z.string().optional(),
	prompt: z.string().optional().describe('What was asked.'),
	result: z.string().optional().describe('What the agent answered, or the question it waits on.'),
	failureReason: z.string().optional(),
	isContentWithheld: z
		.boolean()
		.describe("True for somebody else's run whose content they have not shared: what was asked, answered and held is left out."),
	llmCostUSD: z.number().optional().describe('What the model calls of the run cost.'),
	llmCallCount: z.number().int().optional(),
	createdAt: timestampSchema,
	updatedAt: timestampSchema
});

export const listedRunSchema = runSchema.extend({ heldCall: heldCallSchema.optional() });

export const dailyRunCostSchema = z.object({
	date: z.string(),
	costUSD: z.number(),
	taskRunCount: z.number().int(),
	llmCallCount: z.number().int()
});

const runToolCallSchema = z.object({
	toolName: z.string(),
	status: z.enum(runToolCallStatuses),
	startedAt: timestampSchema,
	endedAt: timestampSchema.optional(),
	failure: z.string().optional()
});

const runContentReaderSchema = z.object({
	personID: z.string(),
	displayName: z.string().optional(),
	state: z.enum(runContentStates)
});

export const runDetailSchema = runSchema.extend({
	heldCall: heldCallSchema
		.extend({ input: z.string().optional().describe('Exactly what toolName would be called with, as JSON text.') })
		.optional(),
	isOwn: z.boolean().describe('True when the caller asked for this run.'),
	toolCalls: z.array(runToolCallSchema).describe('The tools the run called, in order.'),
	requestMessageID: z.string().optional().describe('The message the run was asked in.'),
	answerMessageID: z.string().optional().describe("The agent's latest answer."),
	contentReaders: z.array(runContentReaderSchema).describe('The administrators who asked to read the run, and what they were told.'),
	canAskForContent: z.boolean().describe('True when the caller may ask for the content with host_run_content_request.')
});

export const runOutcomeSchema = z.object({ taskRunID: z.string(), status: z.enum(runStatuses) });

export type RunStatus = (typeof runStatuses)[number];
export type RunDecision = (typeof runDecisions)[number];
export type HeldCall = z.infer<typeof heldCallSchema>;
export type ListedRun = z.infer<typeof listedRunSchema>;
export type DailyRunCost = z.infer<typeof dailyRunCostSchema>;
export type RunToolCall = z.infer<typeof runToolCallSchema>;
export type RunContentReader = z.infer<typeof runContentReaderSchema>;
export type RunDetail = z.infer<typeof runDetailSchema>;
export type RunOutcome = z.infer<typeof runOutcomeSchema>;
