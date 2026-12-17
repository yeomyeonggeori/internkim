import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';
import { handoffEndings } from './secret';

const whatAConnectionIs = "A connection is the requester's own account at an external server of a plugin the company installed: they consent on the sign-in page of the server's authorization server, and the grant is kept as their own secret named after the server, so its tools act as them and as nobody else.";

const serverHintSchema = z.string().trim().min(1).describe(
  'The external server, by its exact name: the server a not_connected refusal named, or one from a plugin_list result. Never invent one.',
);

export const connectionRequestInputSchema = z.strictObject({
  serverHint: serverHintSchema,
  handoff: z.string().describe('Leave unset. The runtime sets it once the requester has had the page.').optional(),
});

export const connectionRequestInputIntentSchema = connectionRequestInputSchema.omit({ handoff: true }).partial();

export const connectionRequestResultSchema = z.strictObject({
  ended: z.enum(handoffEndings).describe(
    'done: the requester consented and the connection is kept. abandoned: they declined or closed the page. expired: nobody answered in time.',
  ),
  server: z.string().describe('The server, by its name.'),
});

export const connectionDeleteInputSchema = z.strictObject({
  serverHint: serverHintSchema,
});

export const connectionDeleteInputIntentSchema = z.strictObject({});

export const connectionDeleteResultSchema = z.strictObject({
  server: z.string().describe('The server, by its name. Its connection is deleted in every case.'),
  revocation: z.enum(['revoked', 'unavailable', 'refused']).describe(
    "revoked: the server's authorization server revoked the grant. unavailable: it offers no way to revoke one. refused: it refused or could not be reached, and revocationRefusal says why. Unless revoked, the requester removes the access in their own account at the provider.",
  ),
  revocationRefusal: z.string().optional(),
  forgotten: z.strictObject({
    taskRuns: z.number().int().describe('Tasks that called the server.'),
    toolCalls: z.number().int().describe('Calls to the server whose inputs and results were deleted.'),
    modelExchanges: z.number().int().describe('Recorded model requests and turn inputs of those tasks that were deleted.'),
  }).describe("What this host's task ledger forgot of what the server answered the requester. The conversation keeps what the agent said.").optional(),
  forgettingRefusal: z.string().describe('Set when the ledger could not forget, saying why; the connection is deleted all the same.').optional(),
});

export const connectionToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'connection_request',
    namespace: 'connection',
    answeredBy: CapabilityAnsweredBy.Local,
    privacyClass: 'requester_secret',
    policyResource: 'tool:connection_request',
    description: `Connect the requester's own account to an external server, when one of its tools answers not_connected. ${whatAConnectionIs} The requester gets a page naming the server, the host they will consent at and the scopes they grant, and is sent there; the call waits while they have the page and answers how it ended.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Interactive,
    requiresUserPresence: true,
    inputSchema: connectionRequestInputSchema,
    inputIntentSchema: connectionRequestInputIntentSchema,
    result: { schema: connectionRequestResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Connect,
  },
  {
    name: 'connection_delete',
    namespace: 'connection',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'requester_secret',
    policyResource: 'tool:connection_delete',
    description: `Delete the requester's own connection to an external server: its authorization server is asked to revoke the grant when it offers a way to, the kept secret is deleted either way, and the host forgets what the server answered the requester, which is each call's input and result and the recorded model exchanges of the tasks that made them. ${whatAConnectionIs}`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: connectionDeleteInputSchema,
    inputIntentSchema: connectionDeleteInputIntentSchema,
    result: { schema: connectionDeleteResultSchema, effects: [{ objectType: 'secret', effect: ResourceMutationEffect.Deleted, resultField: 'server', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.Destructive,
  },
];
