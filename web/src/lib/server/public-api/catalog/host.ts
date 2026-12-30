import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';
import { hostUpdateResultSchema, hostVersionGetResultSchema, releaseTagSchema } from '$lib/host/host-version';

export const hostVersionGetInputSchema = z.strictObject({});

export const hostDiagnosticViews = ['runs', 'run', 'model_call', 'turn_input', 'inbound', 'service_logs', 'requests'] as const;

export const hostDiagnosticsGetInputSchema = z.strictObject({
  view: z.enum(hostDiagnosticViews).describe('The view to read: runs lists executions; run reads its event ledger; model_call reads a recorded model exchange; turn_input reads the recorded input; inbound reads connector events; service_logs reads service logs; requests reads request metrics.'),
  taskRunID: z.string().trim().min(1).optional(),
  id: z.string().trim().min(1).describe('The exact recorded model call or turn input ID, returned by the event ledger.').optional(),
  service: z.string().trim().min(1).describe('The exact service name accepted by the existing log viewer.').optional(),
  conversationID: z.string().trim().min(1).optional(),
  messageID: z.string().trim().min(1).optional(),
  status: z.string().trim().min(1).optional(),
  limit: z.number().int().min(1).max(1000).optional(),
  offset: z.number().int().nonnegative().optional(),
});

export const hostUpdateInputSchema = z.strictObject({
  targetVersion: releaseTagSchema
    .describe('The exact tag of a stable release to install, from host_version_get. Omit it to install the latest stable release; name an older one, such as previousStable, to go back.')
    .optional(),
  startsAt: z.string()
    .describe('An RFC 3339 instant with an offset, only when the requester named a time for the update.')
    .optional(),
  isRequestedNow: z.boolean()
    .describe('True when the requester asked for the update to happen right away.')
    .optional(),
});

export const runContentStates = ['requested', 'shared', 'declined'] as const;

export const hostRunContentRequestInputSchema = z.strictObject({
  taskRunID: z.string().trim().min(1).describe("The exact ID of somebody else's run, as the work history lists it."),
});

export const hostRunContentDecideInputSchema = z.strictObject({
  taskRunID: z.string().trim().min(1).describe("The exact ID of the requester's own run."),
  readerPersonID: z.string().trim().min(1).describe('The exact ID of the administrator who asked, from the contentReaders of the run.'),
  isShared: z.boolean().describe('True to let that administrator read what the run read and wrote, false to decline or to take an agreement back.'),
});

export const hostRunContentResultSchema = z.strictObject({
  taskRunID: z.string(),
  state: z.enum(runContentStates).describe('Where the request stands now.'),
  isChanged: z.boolean().describe('False when it already stood there, and nobody was told again.'),
  requesterEmail: z.string().describe('The person who asked for the run, and who decides.'),
  readerEmail: z.string().describe('The administrator who asked to read it.'),
});

export const hostRunStopInputSchema = z.strictObject({
  taskRunID: z.string().trim().min(1).describe('The exact ID of a run that is still working, as the work history lists it.'),
});

export const hostRunStopResultSchema = z.strictObject({
  taskRunID: z.string(),
  isStopped: z.boolean().describe('False when the run had already ended, or is not one the requester may stop.'),
});

export const hostSessionStopInputSchema = z.strictObject({
  conversationID: z.string().trim().min(1).describe('The exact ID of the messenger conversation the session is in, as the messenger names it, without a platform prefix.'),
  threadRootID: z.string().trim().min(1).describe("The exact ID of the session's first message, whose thread holds the session."),
});

export const hostSessionStopResultSchema = z.strictObject({
  stoppedRunCount: z.number().int().nonnegative().describe('How many runs were still working in the session and are now stopped. Zero when none was, or none the requester may stop.'),
});

export const hostToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'host_diagnostics_get',
    namespace: 'host',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:host_diagnostics_get',
    description: "Read host diagnostics: execution records, event ledger, model exchanges, turn inputs, connector events, service logs and request metrics. Only a company administrator may ask. Their own runs and messages come whole; other people's come as a summary (who, when, status, tools, cost) marked isContentWithheld, unless that person agreed to share the run. Use recorded IDs for detail views. This reads existing evidence and executes no commands supplied by the caller.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: hostDiagnosticsGetInputSchema,
    result: { schema: z.strictObject({ document: z.string().describe('The original view response serialized as JSON, preserving every recorded field.') }), effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'host_version_get',
    namespace: 'host',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:host_version_get',
    description: "Read which version of internkim this company's host runs, the release channel it follows, how it is updated (apt, dnf, pacman or brew), and the latest stable release with its date and release notes, which says whether an update is available. previousStable is the stable release before the installed one. Any member may ask.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: hostVersionGetInputSchema,
    result: { schema: hostVersionGetResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'host_update',
    namespace: 'host',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:host_update',
    description: "Update this company's host to a stable release, or take it back to an older stable one. Only an administrator may, and only on a host that follows the stable channel. The requester is asked to confirm with the consequences and a choice of when; the agent, relay and messenger then restart, and the agent reports the result in this conversation when it is back.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: hostUpdateInputSchema,
    inputIntentSchema: hostUpdateInputSchema,
    result: { schema: hostUpdateResultSchema, effects: [{ objectType: 'host', effect: ResourceMutationEffect.Updated, effectIdentity: ResourceEffectIdentity.Singleton }] },
    sideEffect: CapabilitySideEffect.Destructive,
  },
  {
    modelVisibility: CapabilityModelVisibility.Hidden,
    name: 'host_run_content_request',
    namespace: 'host',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:host_run_content_request',
    description: "Ask the person a run belongs to whether the requester may read what it read and wrote. Only an administrator may ask. The agent asks that person in a direct message with buttons to agree or decline; until they agree, the requester sees the run's summary.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: hostRunContentRequestInputSchema,
    inputIntentSchema: hostRunContentRequestInputSchema.partial(),
    result: { schema: hostRunContentResultSchema, effects: [{ objectType: 'run', effect: ResourceMutationEffect.Updated, resultField: 'taskRunID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    modelVisibility: CapabilityModelVisibility.Hidden,
    name: 'host_run_content_decide',
    namespace: 'host',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:host_run_content_decide',
    description: "Answer an administrator who asked to read one of the requester's own runs: agree, decline, or take an agreement back. Only the person the run belongs to may. The administrator gets a direct message with the answer.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: hostRunContentDecideInputSchema,
    inputIntentSchema: hostRunContentDecideInputSchema.partial(),
    result: { schema: hostRunContentResultSchema, effects: [{ objectType: 'run', effect: ResourceMutationEffect.Updated, resultField: 'taskRunID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    modelVisibility: CapabilityModelVisibility.Hidden,
    name: 'host_run_stop',
    namespace: 'host',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:host_run_stop',
    description: "Stop a run the agent is still working on. Its record stays, marked cancelled, and scheduled repeats are left alone. A member may stop their own runs, an administrator anyone's.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: hostRunStopInputSchema,
    inputIntentSchema: hostRunStopInputSchema.partial(),
    result: { schema: hostRunStopResultSchema, effects: [{ objectType: 'run', effect: ResourceMutationEffect.Updated, resultField: 'taskRunID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    modelVisibility: CapabilityModelVisibility.Hidden,
    name: 'host_session_stop',
    namespace: 'host',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:host_session_stop',
    description: "Stop every run the agent is still working on in one session: the thread a message started in a conversation, the message's own run and every reply's. Their records stay, marked cancelled, and scheduled repeats are left alone. A member stops their own runs, an administrator anyone's.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: hostSessionStopInputSchema,
    inputIntentSchema: hostSessionStopInputSchema.partial(),
    result: { schema: hostSessionStopResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
];
