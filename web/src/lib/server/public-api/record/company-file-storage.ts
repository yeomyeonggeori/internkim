import { z } from 'zod';
import type { CompanyFileStorage } from '$lib/company/file-storage-contract';
import type { RecordContext } from './company';
import { refusalOfPostgresError } from '../refusal';

const storageRows = z.array(
	z.object({
		kept_bytes: z.number(),
		counted_at: z.string().nullable(),
		capacity_bytes: z.number().nullable(),
		subscription_ended_at: z.string().nullable(),
		kept_until: z.string().nullable()
	})
);

function momentOf(answered: string | null): string {
	return answered === null ? '' : new Date(answered).toISOString();
}

export async function companyFileStorageGet(context: RecordContext): Promise<CompanyFileStorage> {
	const { data, error } = await context.caller.rpc('company_file_storage');
	if (error) throw refusalOfPostgresError(error);
	const [row] = storageRows.parse(data ?? []);
	if (!row) throw new Error(`company_file_storage answered nothing for company ${context.companyID}`);
	return {
		keptBytes: row.kept_bytes,
		countedAt: momentOf(row.counted_at),
		capacityBytes: row.capacity_bytes,
		subscriptionEndedAt: momentOf(row.subscription_ended_at),
		keptUntil: momentOf(row.kept_until)
	};
}
