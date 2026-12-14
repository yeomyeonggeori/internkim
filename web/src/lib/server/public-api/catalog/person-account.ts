import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';

export const personAccountDeleteInputSchema = z.strictObject({});

export const personAccountDeleteResultSchema = z.strictObject({
  personID: z.string().describe('The person whose account was deleted, who stays on the record as a departed colleague.'),
});

export const personAccountToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'person_account_delete',
    namespace: 'person',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_task',
    policyResource: 'tool:person_account_delete',
    description: 'Delete the account of the requester, the person signed in, and only theirs: they can never sign in again, and their phone number, consent, preferences, notification devices and private credentials are erased. The company keeps what they did. The person stays on the record as a departed colleague, so their name and picture remain on their messages, tasks, attendance and leave, and their address remains so that inviting it again brings the same person back. The last member of a company is refused, because the company is deleted instead, and so is its last administrator while colleagues remain, until another member administers it. It cannot be undone.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: personAccountDeleteInputSchema,
    result: {
      schema: personAccountDeleteResultSchema,
      effects: [{
        objectType: 'person',
        effect: ResourceMutationEffect.Archived,
        resultField: 'personID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.Destructive,
  },
];

export type PersonAccountDeleteResult = z.infer<typeof personAccountDeleteResultSchema>;
