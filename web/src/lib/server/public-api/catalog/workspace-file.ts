import { z } from 'zod';

import { attachedFileNaming, attachmentsSchema } from './attachments';
import type { CapabilityToolDefinition } from './definition';
import { ResourceMutationEffect } from './definition';
import { callAgainUntilReady, downloadableFileResultSchema, downloadAddressLifetime } from './downloadable-file';
import { listCursorSchema, listLimitSchema, listNextCursorSchema, listTotalCountSchema } from './list-page';
import { CapabilityAnsweredBy, CapabilityEstimatedLatency, CapabilityModelVisibility, CapabilitySideEffect, ResourceEffectIdentity } from './protocol';

export const fileListInputSchema = z.strictObject({
  folderPath: z.string().trim().min(1).describe("The folder to list, by the exact path a file_list result gave it. Omit it for the requester's own home folder.").optional(),
  limit: listLimitSchema('files and folders').optional(),
  cursor: listCursorSchema('file_list').optional(),
});

export const fileListResultSchema = z.strictObject({
  folderPath: z.string().describe('The folder that was listed.'),
  files: z.array(z.strictObject({
    name: z.string(),
    path: z.string().describe('What names it to file_download, to file_list when it is a folder, and in the attachments of a tool that sends files.'),
    isFolder: z.boolean(),
    sizeBytes: z.int(),
    entryCount: z.int().describe('How many files and folders a folder holds, when that is known.').optional(),
    modifiedAt: z.string(),
  })).describe('Folders first, then files, each by name. A folder that does not exist answers none, as an empty one does.'),
  totalCount: listTotalCountSchema('files and folders'),
  nextCursor: listNextCursorSchema('files or folders').optional(),
});

export const fileDownloadInputSchema = z.strictObject({
  path: z.string().trim().min(1).describe('The file, by the exact path a file_list result or another tool gave it.'),
});

export const fileAddInputSchema = z.strictObject({
  attachments: attachmentsSchema.length(1).describe(`The one file to add, named ${attachedFileNaming}.`),
  folderPath: z.string().trim().min(1).describe("The folder to put it in, by the path a file_list result gave it. One that is not there yet is made. Omit it for the requester's own home folder.").optional(),
});

export const fileAddInputIntentSchema = fileAddInputSchema.partial();

export const fileAddResultSchema = z.strictObject({
  isAdded: z.boolean().describe('False only while a file too large for one call is still being written. Call again with the same input until it is true.'),
  path: z.string().describe('Where the file is, which may be a numbered name when the folder already held that one. Present once isAdded is true.').optional(),
  sizeBytes: z.int().describe('The size of the file. 0 while it is not known yet.'),
  copiedBytes: z.int().describe('How much is written so far, while isAdded is false.').optional(),
});

const whoseFilesTheseAre = "The workspace is the disk of the company's computer where the requester and the agent working for them keep files. What the requester's own account there may not open is refused.";

export const workspaceFileToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'file_list',
    namespace: 'file',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_document',
    policyResource: 'tool:file_list',
    description: `List the files and folders in one folder of the requester's workspace, starting from their home folder. ${whoseFilesTheseAre} Company documents everyone reads are in the data room instead: company_document_list.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: fileListInputSchema,
    result: { schema: fileListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'file_download',
    namespace: 'file',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_document',
    policyResource: 'tool:file_download',
    description: `Download one file of the requester's workspace, such as one file_list lists or image_generate saved: the answer is an address that opens it for ${downloadAddressLifetime}, never the bytes. ${callAgainUntilReady} ${whoseFilesTheseAre}`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: fileDownloadInputSchema,
    result: { schema: downloadableFileResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'file_add',
    namespace: 'file',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_document',
    policyResource: 'tool:file_add',
    description: `Add one file to a folder of the requester's workspace, where it stays and the agent can work on it. For a file on your own computer, call file_upload and PUT its bytes first, then name the attachment it answered here. Nothing is overwritten: a name already taken gets a number. Most files are added in one call. One that needs longer answers isAdded false: call again with the same input. The same file added to the same folder again within ten minutes answers the first one, so a retry makes no second copy. ${whoseFilesTheseAre}`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: fileAddInputSchema,
    inputIntentSchema: fileAddInputIntentSchema,
    result: {
      schema: fileAddResultSchema,
      effects: [{
        objectType: 'file',
        effect: ResourceMutationEffect.Created,
        resultField: 'path',
        effectIdentity: ResourceEffectIdentity.Path,
        when: { resultField: 'isAdded', equals: true },
      }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
];
