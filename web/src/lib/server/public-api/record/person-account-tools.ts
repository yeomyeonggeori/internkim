import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RecordContext } from './company';
import type { PersonAccountDeleteResult } from '../catalog/person-account';
import { InputRefused, refusalOfPostgresError, type PostgresError } from '../refusal';
import { assetBucket } from '../asset-address';

type WithdrawalError = PostgresError & { hint?: string };

const withdrawalRefusalCodes = new Set(['person_is_last_member', 'person_is_last_administrator']);

const withdrawalSchema = z.object({ account: z.guid().nullable(), picture: z.string().nullable() });

function refusalOfWithdrawal(error: WithdrawalError): Error {
	if (error.hint && withdrawalRefusalCodes.has(error.hint)) return new InputRefused(error.message, error.hint);
	return refusalOfPostgresError(error);
}

async function deleteAccount(accountDirectory: SupabaseClient, accountID: string): Promise<void> {
	const { error } = await accountDirectory.auth.admin.deleteUser(accountID);
	if (!error || error.status === 404) return;
	throw new Error(`the member withdrew but account ${accountID} was not deleted: ${error.status ?? 'no status'} ${error.message}`);
}

async function removePicture(accountDirectory: SupabaseClient, picturePath: string): Promise<void> {
	const removed = await accountDirectory.storage.from(assetBucket).remove([picturePath]);
	if (removed.error) throw new Error(`the member withdrew but picture ${picturePath} was not removed: ${removed.error.message}`);
	const released = await accountDirectory.from('abandoned_asset').delete().eq('path', picturePath);
	if (released.error) throw new Error(`picture ${picturePath} was removed but stays queued as abandoned: ${released.error.message}`);
}

export async function personAccountDelete(context: RecordContext): Promise<PersonAccountDeleteResult> {
	const { data, error } = await context.caller.rpc('member_withdraw_self');
	if (error) throw refusalOfWithdrawal(error);
	const parsed = withdrawalSchema.safeParse(data);
	if (!parsed.success) throw new Error(`member_withdraw_self answered ${JSON.stringify(data)}, which is not an account and a picture`);
	if (parsed.data.account) await deleteAccount(context.accountDirectory, parsed.data.account);
	if (parsed.data.picture) await removePicture(context.accountDirectory, parsed.data.picture);
	return { personID: context.requesterID };
}
