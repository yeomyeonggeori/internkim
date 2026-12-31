import { z } from 'zod';

import { largestKeptPictureBytes, pictureFormatsEveryBrowserShows } from '$lib/profile/member-picture';
import { attachmentsSchema } from './attachments';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';
import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';

const largestPictureMebibytes = largestKeptPictureBytes / (1024 * 1024);

export const personPictureSetInputSchema = z.strictObject({
  attachments: attachmentsSchema.length(1).describe('The picture, by the attachment file_upload answered once its bytes were PUT there with their own Content-Type.'),
});

export const personPictureSetInputIntentSchema = personPictureSetInputSchema.partial();

export const personPictureSetResultSchema = z.strictObject({
  personID: z.string().describe('The requester, whose picture this now is.'),
});

export const personPictureToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'person_picture_set',
    namespace: 'person',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_task',
    policyResource: 'tool:person_picture_set',
    description: `Set the profile picture of the requester, and only theirs, everywhere colleagues see it: in the company messenger and in the app. Takes one ${pictureFormatsEveryBrowserShows.join(', ')} file of at most ${largestPictureMebibytes} MiB that file_upload took. It is shown as a circle, so a square of about 512 pixels with the face in the middle fits best. What the file says about where and with what it was taken is removed. Needs a linked messenger account.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: personPictureSetInputSchema,
    inputIntentSchema: personPictureSetInputIntentSchema,
    result: {
      schema: personPictureSetResultSchema,
      effects: [{
        objectType: 'person_picture',
        effect: ResourceMutationEffect.Updated,
        resultField: 'personID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
];

export type PersonPictureSetInput = z.infer<typeof personPictureSetInputSchema>;
export type PersonPictureSetResult = z.infer<typeof personPictureSetResultSchema>;
