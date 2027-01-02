import { z } from 'zod';

export const messengerMentionsSchema = z.object({
	externalIDs: z.array(z.string()),
	isEveryone: z.boolean()
});

const personalReactionSchema = z.object({
	emoji: z.string(),
	imageURL: z.string().optional(),
	byExternalIDs: z.array(z.string())
});

const personalAttachmentSchema = z.object({
	id: z.string(),
	filename: z.string(),
	contentType: z.string(),
	sizeBytes: z.number(),
	digest: z.string().optional(),
	widthPixels: z.number().optional(),
	heightPixels: z.number().optional()
});

export const personalMessageSchema = z.object({
	id: z.string(),
	conversationID: z.string(),
	parentID: z.string().optional(),
	authorExternalID: z.string(),
	body: z.string(),
	postedAt: z.string(),
	editedAt: z.string().optional(),
	mentions: messengerMentionsSchema.optional(),
	reactions: z.array(personalReactionSchema),
	attachments: z.array(personalAttachmentSchema),
	ask: z.unknown().optional(),
	answeredMessageIDs: z.array(z.string()).optional(),
	isCheckpoint: z.boolean().optional(),
	isFailure: z.unknown().optional(),
	isRawFailure: z.unknown().optional(),
	isWordsOnlyAnswer: z.unknown().optional(),
	failureCause: z.unknown().optional(),
	isTemporary: z.boolean().optional(),
	lastReplyAt: z.string().optional(),
	webhook: z.object({ name: z.string() }).optional()
});
