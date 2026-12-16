import { invokeTool } from '$lib/public-api-call';
import { companyFileStorageResultSchema, type CompanyFileStorage } from './file-storage-contract';

export async function companyFileStorage(): Promise<CompanyFileStorage> {
	return companyFileStorageResultSchema.parse(await invokeTool<unknown>('company_file_storage_get', {}));
}
