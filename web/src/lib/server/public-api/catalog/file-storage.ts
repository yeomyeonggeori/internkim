import { z } from 'zod';

import { CapabilityAnsweredBy, CapabilityEstimatedLatency, CapabilityModelVisibility, CapabilitySideEffect } from './protocol';
import type { CapabilityToolDefinition } from './definition';
import { companyFileStorageResultSchema } from '$lib/company/file-storage-contract';

export const companyFileStorageGetInputSchema = z.strictObject({});

export const fileStorageToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'company_file_storage_get',
    namespace: 'company',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:company_file_storage_get',
    description: "What the company keeps in file storage until it is deleted and how much it may keep: the bytes kept, when they were last counted, the capacity for messenger attachments, and, once a subscription has ended, when it ended and when the kept attachments leave storage. Only an administrator reads it.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: companyFileStorageGetInputSchema,
    result: { schema: companyFileStorageResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
];
