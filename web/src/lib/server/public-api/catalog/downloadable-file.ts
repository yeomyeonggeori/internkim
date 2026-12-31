import { z } from 'zod';
import { lifetimeInWords, readableForSeconds } from '$lib/file-store/address';

export const downloadAddressLifetime = lifetimeInWords(readableForSeconds);

export const callAgainUntilReady =
  'Most files are answered in one call. One that needs longer answers isReady false: call again with the same input.';

export const downloadableFileResultSchema = z.strictObject({
  fileName: z.string(),
  isReady: z.boolean().describe('False only while a file too large for one call is still being copied. Call again with the same input until it is true.'),
  downloadURL: z.string().describe(`Where to GET the bytes, with no other credential, for ${downloadAddressLifetime}. Anyone holding it can read the file, so do not post it. Present once isReady is true.`).optional(),
  sizeBytes: z.int().describe('The size of the file. 0 while it is not known yet.'),
  copiedBytes: z.int().describe('How much is copied so far, while isReady is false.').optional(),
});

export type DownloadableFileResult = z.infer<typeof downloadableFileResultSchema>;
