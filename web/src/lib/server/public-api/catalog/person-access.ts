import { z } from 'zod';

import { publicAPIPermissions } from '$lib/public-api-permission';
import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';
import { listCursorSchema, listLimitSchema, listNextCursorSchema, listTotalCountSchema } from './list-page';

const permissionSchema = z.enum(publicAPIPermissions)
  .describe('What it may do. Each reaches everything before it: read, write, delete.');

const personalAccessTokenSchema = z.strictObject({
  tokenName: z.string(),
  permission: permissionSchema,
  expiresAt: z.string(),
  lastUsedAt: z.string().nullable().describe('When a call last carried it, to the minute. Null when none has.'),
  madeThroughClientID: z.string().nullable().describe('The clientID of the connected app it was made through, which ends it when that app is disconnected. Null when the person made it in the app.'),
  isMakingThisCall: z.boolean(),
});

export const personTokenListInputSchema = z.strictObject({
  limit: listLimitSchema('tokens').optional(),
  cursor: listCursorSchema('person_token_list').optional(),
});

export const personTokenListResultSchema = z.strictObject({
  tokens: z.array(personalAccessTokenSchema),
  totalCount: listTotalCountSchema('tokens'),
  nextCursor: listNextCursorSchema('tokens').optional(),
});

export const personTokenDeleteInputSchema = z.strictObject({
  tokenName: z.string().trim().min(1).max(64).describe('The exact name of the token, as person_token_list answers it.'),
});

export const personTokenDeleteResultSchema = z.strictObject({
  tokenName: z.string(),
});

const connectedAppSchema = z.strictObject({
  clientID: z.string(),
  name: z.string().describe('The name the app registered itself under. Two connections of one app share it.'),
  permission: permissionSchema,
  grantedAt: z.string().describe('When the person allowed it.'),
});

export const personConnectedAppListInputSchema = z.strictObject({
  limit: listLimitSchema('apps').optional(),
  cursor: listCursorSchema('person_connected_app_list').optional(),
});

export const personConnectedAppListResultSchema = z.strictObject({
  apps: z.array(connectedAppSchema),
  totalCount: listTotalCountSchema('apps'),
  nextCursor: listNextCursorSchema('apps').optional(),
});

export const personConnectedAppDeleteInputSchema = z.strictObject({
  appHint: z.string().trim().min(1).max(256).describe('The connected app to disconnect: its exact clientID, or its CURRENT name as person_connected_app_list answers it. A name two connections share is refused with both to choose between.'),
});

export const personConnectedAppDeleteResultSchema = z.strictObject({
  clientID: z.string(),
  name: z.string(),
});

export const personAccessToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'person_token_list',
    namespace: 'person',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_preference',
    policyResource: 'tool:person_token_list',
    description: "List the requester's own personal access tokens, the keys scripts and other programs call this API with: each one's name, what it may do, when it expires and when it was last used. A token's value is shown once, where it is made in the app's settings, and nothing reads it again.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: personTokenListInputSchema,
    result: { schema: personTokenListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'person_token_delete',
    namespace: 'person',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_preference',
    policyResource: 'tool:person_token_delete',
    description: "Revoke one of the requester's own personal access tokens: whatever calls with it is refused from the next call on. The token making this call is refused, since it cannot revoke itself. A revoked token does not come back; the person makes another in the app's settings.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: personTokenDeleteInputSchema,
    inputIntentSchema: personTokenDeleteInputSchema.partial(),
    result: {
      schema: personTokenDeleteResultSchema,
      effects: [{
        objectType: 'personal_access_token',
        effect: ResourceMutationEffect.Deleted,
        resultField: 'tokenName',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.Destructive,
  },
  {
    name: 'person_connected_app_list',
    namespace: 'person',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_preference',
    policyResource: 'tool:person_connected_app_list',
    description: "List the apps the requester connected to their own account by signing in and allowing them, such as a coding agent: each one's name, what it may do and when it was allowed. The person raises or lowers what an app may do in the app's settings.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: personConnectedAppListInputSchema,
    result: { schema: personConnectedAppListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'person_connected_app_delete',
    namespace: 'person',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_preference',
    policyResource: 'tool:person_connected_app_delete',
    description: "Disconnect one app from the requester's own account: its next call is refused, and so is every personal access token made through it. Disconnecting the app that makes this call ends its own access. The person connects an app again by signing in from it.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: personConnectedAppDeleteInputSchema,
    inputIntentSchema: personConnectedAppDeleteInputSchema.partial(),
    result: {
      schema: personConnectedAppDeleteResultSchema,
      effects: [{
        objectType: 'connected_app',
        effect: ResourceMutationEffect.Deleted,
        resultField: 'clientID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.Destructive,
  },
];

export type PersonTokenListInput = z.infer<typeof personTokenListInputSchema>;
export type PersonTokenListResult = z.infer<typeof personTokenListResultSchema>;
export type PersonTokenDeleteInput = z.infer<typeof personTokenDeleteInputSchema>;
export type PersonTokenDeleteResult = z.infer<typeof personTokenDeleteResultSchema>;
export type PersonConnectedAppListInput = z.infer<typeof personConnectedAppListInputSchema>;
export type PersonConnectedAppListResult = z.infer<typeof personConnectedAppListResultSchema>;
export type PersonConnectedAppDeleteInput = z.infer<typeof personConnectedAppDeleteInputSchema>;
export type PersonConnectedAppDeleteResult = z.infer<typeof personConnectedAppDeleteResultSchema>;
