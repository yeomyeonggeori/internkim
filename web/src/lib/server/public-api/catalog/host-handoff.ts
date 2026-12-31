import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';

export const openHandoffKinds = ['browser', 'desktop', 'secret', 'connection'] as const;

export const handoffOutcomes = ['done', 'abandoned'] as const;

const openHandoffSchema = z.strictObject({
  handoffID: z.string(),
  kind: z.enum(openHandoffKinds).describe("What is waiting. browser: a step on a web page the agent has open. desktop: a step in an app or a browser window on the requester's own computer. secret: a password or key to type on a page of the app. connection: a sign-in to another service."),
  step: z.string().describe('What the agent asks the requester to do.'),
  subject: z.string().describe('What it is about: the site, the app, the secret or the service. Empty when the agent named none.'),
  expiresAt: z.string().describe('When it ends by itself, undone.'),
  pageURL: z.string().describe('The page of the app where the requester does the step, after signing in.'),
  canBeMarkedDone: z.boolean().describe('Whether host_handoff_update takes done for it. A step taken on pageURL ends there.'),
});

export const hostHandoffListInputSchema = z.strictObject({});

export const hostHandoffListResultSchema = z.strictObject({
  handoffs: z.array(openHandoffSchema),
});

export const hostHandoffUpdateInputSchema = z.strictObject({
  handoffID: z.string().trim().min(1).describe('The exact ID of the hand-over, from host_handoff_list.'),
  outcome: z.enum(handoffOutcomes).describe('done: the requester says they finished the step, taken only where canBeMarkedDone is true. abandoned: they will not do it, and the agent goes on without it.'),
});

export const hostHandoffUpdateResultSchema = z.strictObject({
  handoffID: z.string(),
  outcome: z.enum(handoffOutcomes),
});

export const hostHandoffToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'host_handoff_list',
    namespace: 'host',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:host_handoff_list',
    description: 'List the hand-overs waiting for the requester: steps the agent stopped at because only they may take them, such as a sign-in, a password or a permission. Each says what to do, until when, and the page to do it on. It answers the requester\'s own and nobody else\'s, and never a password, a code or a picture of the screen.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: hostHandoffListInputSchema,
    result: { schema: hostHandoffListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'host_handoff_update',
    namespace: 'host',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:host_handoff_update',
    description: "End one hand-over waiting for the requester, so the agent goes on: say they finished a step on their own computer, or give up any of them. A sign-in, a secret or a connection is finished only on its own page. Only the person it waits for may, and saying done for a step nobody took misleads the agent.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: hostHandoffUpdateInputSchema,
    inputIntentSchema: hostHandoffUpdateInputSchema.partial(),
    result: {
      schema: hostHandoffUpdateResultSchema,
      effects: [{ objectType: 'handoff', effect: ResourceMutationEffect.Updated, resultField: 'handoffID', effectIdentity: ResourceEffectIdentity.ID }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
];
