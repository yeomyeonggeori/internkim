import { z } from 'zod';

export const commandLinesPerCall = 20;

export function commandLinesSchema(description: string) {
  return z.array(z.array(z.string()).min(1))
    .min(1)
    .max(commandLinesPerCall)
    .describe(description);
}

const commandAttachmentSchema = z.strictObject({
  filename: z.string().min(1),
  contentType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  contentBase64: z.string().min(1),
});

export const commandLinesResultSchema = z.strictObject({
  output: z.string().describe("Each command's JSON envelope as the program printed it, in order, under the line that asked for it when there were several. A snapshot asked for again at a smaller depth carries a note saying so. When the call stopped early, a line says at which command. When the last command that ran acted, the snapshot then taken of what it left follows."),
  attachments: z.array(commandAttachmentSchema)
    .describe('The pictures screenshot commands took. Their envelopes then carry their size without the picture.')
    .optional(),
});
