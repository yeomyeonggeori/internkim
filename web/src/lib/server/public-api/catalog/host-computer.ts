import { z } from 'zod';

import { shownModelPayers } from '$lib/company/credits-contract';
import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';

export const hostComputerStates = ['ready', 'getting_ready', 'waiting_for_company_key'] as const;

const siteSchema = z.string().describe('Where it stands, such as a room or an office. Computers that share power and an internet line carry the same one, so that a copy of the company is kept somewhere else too. Empty when nobody said.');

const hostComputerSchema = z.strictObject({
  computerID: z.string(),
  name: z.string().nullable().describe('The name the computer gives itself on its network.'),
  shortID: z.string().describe("The last characters of computerID, which the app's settings show beside the name."),
  site: siteSchema,
  state: z.enum(hostComputerStates).describe('ready: it can carry the company. getting_ready: it is still copying what the company keeps. waiting_for_company_key: it was not given the key that opens what the company keeps.'),
  lastSeenAt: z.string().nullable().describe('When it last reported in. Null when it never has.'),
  companyDataShare: z.number().nullable().describe('How much of what the company keeps it holds, from 0 to 1. Null when it has not said.'),
  isCloudKim: z.boolean().describe('True for the computer hosted for the company, which is started and removed only in the app.'),
});

export const hostComputerListInputSchema = z.strictObject({});

export const hostComputerListResultSchema = z.strictObject({
  computers: z.array(hostComputerSchema),
  newestBackupAt: z.string().nullable().describe('When the newest backup kept outside these computers was made. Null when there is none.'),
  modelsPaidBy: z.enum(shownModelPayers).describe("What pays for the AI models: the subscription's credits, the company's own key, or nothing, which stops the agent. unknown until the computer says."),
  connectionFile: z.strictObject({
    isIssued: z.boolean(),
    lastSeenAt: z.string().nullable().describe('When a computer set up with it last reported in.'),
  }).describe('The file that connects a computer the company set up itself, made and downloaded only in the app.'),
});

const computerHintSchema = z.string().trim().min(1).max(256).describe(
  'The computer to act on: its exact computerID or shortID, or its CURRENT name or site as host_computer_list answers it. One that several computers share is refused with them to choose between.',
);

export const hostComputerUpdateInputSchema = z.strictObject({
  computerHint: computerHintSchema,
  site: z.string().trim().max(256).describe('Where it stands now. An empty string clears it.'),
});

export const hostComputerDeleteInputSchema = z.strictObject({
  computerHint: computerHintSchema,
  stopsTheAgent: z.boolean().describe('True only when the requester was told that no other computer can carry the company, so the agent and the messenger stop, and wants this one disconnected all the same.').optional(),
});

export const hostComputerDeleteResultSchema = z.strictObject({
  computerID: z.string(),
  name: z.string().nullable(),
  remainingCount: z.number().int().describe('How many computers the company still has.'),
});

export const hostComputerToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'host_computer_list',
    namespace: 'host',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:host_computer_list',
    description: "List the company's own computers, the ones its agent and messenger run on: where each stands, whether it is ready to carry the company and when it last reported in, with the newest backup and what pays for the AI models. Only an administrator reads it. host_version_get says which release they run.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: hostComputerListInputSchema,
    result: { schema: hostComputerListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'host_computer_update',
    namespace: 'host',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:host_computer_update',
    description: "Change where one of the company's computers is said to stand. Nothing on the computer changes. Only an administrator may.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: hostComputerUpdateInputSchema,
    inputIntentSchema: hostComputerUpdateInputSchema.partial(),
    result: {
      schema: hostComputerSchema,
      effects: [{ objectType: 'computer', effect: ResourceMutationEffect.Updated, resultField: 'computerID', effectIdentity: ResourceEffectIdentity.ID }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: 'host_computer_delete',
    namespace: 'host',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:host_computer_delete',
    description: "Disconnect one of the company's computers. It belongs to no company from then on, and connecting it again takes the code it shows, read by somebody beside it. One that no other can take over from is refused unless stopsTheAgent is true, because the agent and the messenger stop without it. The computer hosted in the cloud is removed only in the app. Only an administrator may.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: hostComputerDeleteInputSchema,
    inputIntentSchema: hostComputerDeleteInputSchema.partial(),
    result: {
      schema: hostComputerDeleteResultSchema,
      effects: [{ objectType: 'computer', effect: ResourceMutationEffect.Deleted, resultField: 'computerID', effectIdentity: ResourceEffectIdentity.ID }],
    },
    sideEffect: CapabilitySideEffect.Destructive,
  },
];

export type HostComputer = z.infer<typeof hostComputerSchema>;
export type HostComputerListResult = z.infer<typeof hostComputerListResultSchema>;
export type HostComputerUpdateInput = z.infer<typeof hostComputerUpdateInputSchema>;
export type HostComputerDeleteInput = z.infer<typeof hostComputerDeleteInputSchema>;
export type HostComputerDeleteResult = z.infer<typeof hostComputerDeleteResultSchema>;
