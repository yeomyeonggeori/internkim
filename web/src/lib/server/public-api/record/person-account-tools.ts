import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RecordContext } from './company';
import type { PersonAccountDeleteResult } from '../catalog/person-account';
import { InputRefused, refusalOfPostgresError, type PostgresError } from '../refusal';

type WithdrawalError = PostgresError & { hint?: string };

const withdrawalRefusalCodes = new Set(['person_is_last_member', 'person_is_last_administrator']);

const accountOfWithdrawalSchema = z.guid().nullable();

function refusalOfWithdrawal(error: WithdrawalError): Error {
	if (error.hint && withdrawalRefusalCodes.has(error.hint)) return new InputRefused(error.message, error.hint);
	return refusalOfPostgresError(error);
}

async function deleteAccount(accountDirectory: SupabaseClient, accountID: string): Promise<void> {
	const { error } = await accountDirectory.auth.admin.deleteUser(accountID);
	if (!error || error.status === 404) return;
	throw new Error(`the member withdrew but account ${accountID} was not deleted: ${error.status ?? 'no status'} ${error.message}`);
}

export async function personAccountDelete(context: RecordContext): Promise<PersonAccountDeleteResult> {
	const { data, error } = await context.caller.rpc('member_withdraw_self');
	if (error) throw refusalOfWithdrawal(error);
	const parsed = accountOfWithdrawalSchema.safeParse(data);
	if (!parsed.success) throw new Error(`member_withdraw_self answered ${JSON.stringify(data)}, which is not an account or nothing`);
	if (parsed.data) await deleteAccount(context.accountDirectory, parsed.data);
	return { personID: context.requesterID };
}
