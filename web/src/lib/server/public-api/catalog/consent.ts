import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';

export const personConsentGetInputSchema = z.strictObject({});

export const personConsentAddInputSchema = z.strictObject({});

export const personConsentResultSchema = z.strictObject({
  hasConsented: z.boolean(),
  consentedAt: z.string().describe('When the requester first agreed, as an ISO 8601 moment, or empty while they have not.'),
});

const consentAgreements = 'the terms of service, the privacy policy, and sending their messages and files to outside AI services';

export const consentToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'person_consent_get',
    namespace: 'person',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_consent',
    policyResource: 'tool:person_consent_get',
    description: `Whether the requester, the person signed in, has given the consent the app asks for before their first use, to ${consentAgreements}, and when they first gave it. It is the requester's own, and nobody else's consent is read.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: personConsentGetInputSchema,
    result: { schema: personConsentResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'person_consent_add',
    namespace: 'person',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_consent',
    policyResource: 'tool:person_consent_add',
    description: `Record that the requester gives the consent the app asks for before their first use, to ${consentAgreements}. Only the requester can give their own, and the person pressing agree is the requester. Giving it again keeps the moment it was first given.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: personConsentAddInputSchema,
    result: { schema: personConsentResultSchema, effects: [{ objectType: 'person_consent', effect: ResourceMutationEffect.Updated, effectIdentity: ResourceEffectIdentity.Singleton }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
];

export type PersonConsentResult = z.infer<typeof personConsentResultSchema>;
