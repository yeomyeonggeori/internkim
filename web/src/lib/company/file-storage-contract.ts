import { z } from 'zod';

export const companyFileStorageResultSchema = z.strictObject({
  keptBytes: z.number().int().describe('Bytes the company keeps until they are deleted: kept messenger attachments, data room documents and pictures, as of the daily count plus the attachments kept since.'),
  countedAt: z.string().describe('When the daily total was last counted, as an ISO 8601 moment, or empty before the first count.'),
  capacityBytes: z.number().int().nullable().describe('How many bytes of messenger attachments the company may keep until they are deleted; 0 without a subscription, null where the deployment bills nobody and sets no limit.'),
  subscriptionEndedAt: z.string().describe('When the subscription fully ended, as an ISO 8601 moment, or empty while it has not.'),
  keptUntil: z.string().describe('When the kept messenger attachments leave file storage after the subscription ended, as an ISO 8601 moment, or empty when nothing is scheduled to leave.'),
});

export type CompanyFileStorage = z.infer<typeof companyFileStorageResultSchema>;

export type FileStorageFill = 'unlimited' | 'without-subscription' | 'room' | 'nearly-full' | 'full';

const nearlyFullShare = 0.9;

export function fillOf(storage: Pick<CompanyFileStorage, 'keptBytes' | 'capacityBytes'>): FileStorageFill {
  if (storage.capacityBytes === null) return 'unlimited';
  if (storage.capacityBytes === 0) return 'without-subscription';
  if (storage.keptBytes >= storage.capacityBytes) return 'full';
  if (storage.keptBytes >= storage.capacityBytes * nearlyFullShare) return 'nearly-full';
  return 'room';
}
