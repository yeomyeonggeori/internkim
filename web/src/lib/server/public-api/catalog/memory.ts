import { z } from 'zod';

import { memoryFactSchema, memoryIndexSchema, memoryLayerSchema, memoryScopeTypes } from '$lib/memory/memory-fact';
import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';
import { changedIdentitiesSchema } from './changed-identities';
import { listCursorSchema, listLimitSchema, listNextCursorSchema, listTotalCountSchema } from './list-page';

export const memoryFactListInputSchema = z.strictObject({
  scopeType: z.enum(memoryScopeTypes).describe("Only the memory of this kind: person for the requester's own, circle for their circles', workspace for the company's. Omit it for all three.").optional(),
  limit: listLimitSchema('facts').optional(),
  cursor: listCursorSchema('memory_fact_list').optional(),
});

export const memoryFactListResultSchema = z.strictObject({
  personID: z.string(),
  layers: z.array(memoryLayerSchema).describe('Every memory the requester reads, nearest first, empty ones included.'),
  index: memoryIndexSchema.describe('How many facts can be found by meaning with the current model, and how many wait to be indexed again.'),
  facts: z.array(memoryFactSchema).describe('Newest first.'),
  totalCount: listTotalCountSchema('facts'),
  nextCursor: listNextCursorSchema('facts').optional(),
});

export const memoryFactDeleteInputSchema = z.strictObject({
  factIDs: z.array(z.string().min(1)).min(1).describe('The exact factIDs to delete, as memory_fact_list gives them.'),
  reason: z.string().max(500).describe('Why the agent should forget them, kept with the deletion.').optional(),
});

export const memoryFactDeleteResultSchema = z.strictObject({
  factIDs: changedIdentitiesSchema('The facts that were deleted. One left out was already gone, or is not in a memory the requester reads.'),
});

export const memoryToolDefinitions: CapabilityToolDefinition[] = [
  {
    modelVisibility: CapabilityModelVisibility.Hidden,
    name: 'memory_fact_list',
    namespace: 'memory',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_memory',
    policyResource: 'tool:memory_fact_list',
    description: "List every fact in the agent's memory that the requester may read: their own, those of the circles they belong to, and the company's. Each fact says when it was learned and how firmly it is held. Use it to see what the agent knows and to find the factID to delete.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: memoryFactListInputSchema,
    result: { schema: memoryFactListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    modelVisibility: CapabilityModelVisibility.Hidden,
    name: 'memory_fact_delete',
    namespace: 'memory',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_memory',
    policyResource: 'tool:memory_fact_delete',
    description: "Delete facts from the agent's memory, so that it no longer recalls them. It cannot be undone. The requester may delete their own facts and those shared with them. A fact of a circle or of the company is gone for everyone who shares it, so check its scopeType before deleting one.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: memoryFactDeleteInputSchema,
    inputIntentSchema: memoryFactDeleteInputSchema.partial(),
    result: { schema: memoryFactDeleteResultSchema, effects: [{ objectType: 'memory_fact', effect: ResourceMutationEffect.Deleted, resultField: 'factIDs', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.Destructive,
  },
];
