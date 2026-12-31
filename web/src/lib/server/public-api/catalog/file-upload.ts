import { z } from 'zod';

import { CapabilityAnsweredBy, CapabilityEstimatedLatency, CapabilityModelVisibility, CapabilitySideEffect } from './protocol';
import type { CapabilityToolDefinition } from './definition';

export const mostFilesInOneUpload = 20;

export const fileUploadInputSchema = z.strictObject({
  fileNames: z.array(z.string().trim().min(1).max(255)).min(1).max(mostFilesInOneUpload).describe(
    'The name of each file with its extension, as whoever receives it should see it, such as report.pdf. A folder in front of the name is dropped.',
  ),
});

export const fileUploadInputIntentSchema = fileUploadInputSchema.partial();

const uploadHeaderSchema = z.strictObject({ name: z.string(), value: z.string() });

export const fileUploadResultSchema = z.strictObject({
  uploads: z.array(z.strictObject({
    fileName: z.string(),
    uploadURL: z.string().describe('Where to PUT the bytes, once, within two hours.'),
    headers: z.array(uploadHeaderSchema).describe('The headers the PUT carries. They keep the name of the file.'),
    attachment: z.string().describe('What names the file in attachments once its bytes are there.'),
  })).describe('One place for each name, in the order asked.'),
});

export const fileUploadToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'file_upload',
    namespace: 'file',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_document',
    policyResource: 'tool:file_upload',
    description: "Upload files that are on the computer you run on, so that a tool taking attachments can carry them: an email, a message, an import, a web page. This API cannot read a path on your computer. Give the file names, PUT each file's bytes to its uploadURL with the headers answered and the file's own Content-Type, as curl --globoff --upload-file does, then name each answered attachment in the attachments of the tool that sends it. Only the requester can read or send an uploaded file, and it is deleted after a day; a file to keep goes to the requester's workspace with file_add, or to the data room with company_document_upload.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: fileUploadInputSchema,
    inputIntentSchema: fileUploadInputIntentSchema,
    result: { schema: fileUploadResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
];

export type FileUploadInput = z.infer<typeof fileUploadInputSchema>;
export type FileUploadResult = z.infer<typeof fileUploadResultSchema>;
