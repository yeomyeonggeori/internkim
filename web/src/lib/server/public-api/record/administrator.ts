import type { RecordContext } from './company';
import { AccessRefused, refusalOfPostgresError } from '../refusal';

export async function refuseUnlessAWorkingAdministratorAsks(context: RecordContext, doing: string): Promise<void> {
	const { data: isAdministrator, error } = await context.caller.rpc('is_company_admin');
	if (error) throw refusalOfPostgresError(error);
	if (isAdministrator !== true) throw new AccessRefused(`only an administrator ${doing}`, 'administrator_only');
}
