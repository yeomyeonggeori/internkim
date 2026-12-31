import { z } from 'zod';

export const memoryScopeTypes = ['person', 'circle', 'workspace'] as const;

const timestampSchema = z.iso.datetime({ offset: true });

export const memoryLayerSchema = z.object({
	scopeType: z
		.enum(memoryScopeTypes)
		.describe("Who the memory belongs to: person is the requester's own, circle is shared by one circle, workspace by the whole company."),
	scopeID: z.string().optional().describe('The person or the circle it belongs to. Absent for workspace.')
});

export const memoryFactSchema = z.object({
	factID: z.string(),
	originID: z.string().describe('Names what the fact was learned from. Facts learned at once share it.'),
	...memoryLayerSchema.shape,
	isStatic: z.boolean().describe('True for a standing fact, such as a preference; false for something that happened.'),
	content: z.string(),
	occurredAt: timestampSchema.optional(),
	occurredUntil: timestampSchema.optional(),
	validUntil: timestampSchema.optional(),
	importance: z.number().int().describe('From 1 to 5.'),
	storageStrength: z.number().describe('How firmly it is held. Recalling a fact strengthens it.'),
	createdAt: timestampSchema,
	lastRecalledAt: timestampSchema.optional(),
	coldSince: timestampSchema.optional().describe('Set when the fact has gone unused so long that it no longer comes to mind.'),
	triggerPhrases: z.array(z.string()).describe('The situations that bring the fact to mind.')
});

export const memoryIndexSchema = z.object({
	embeddingModel: z.string(),
	current: z.number().int(),
	stale: z.number().int()
});

export type MemoryFact = z.infer<typeof memoryFactSchema>;
export type MemoryLayer = z.infer<typeof memoryLayerSchema>;
