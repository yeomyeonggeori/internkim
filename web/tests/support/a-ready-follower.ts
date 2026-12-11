import type { SupabaseClient } from '@supabase/supabase-js';
import { boxOfPublicKey, reportBoxShare } from '../../src/lib/server/box';

export async function theHolderWroteNothingForAMinute(client: SupabaseClient, companyID: string): Promise<void> {
	const aMinuteAgo = new Date(Date.now() - 60_000).toISOString();
	await client.from('company_lease').upsert({ company_id: companyID, held_since: aMinuteAgo });
}

export async function holdTheWholeLogOn(client: SupabaseClient, companyID: string, publicKey: string): Promise<string[]> {
	const baseBackup = `${companyID}/base/internkim-base-20261209T000000Z.json`;
	await client.storage.from('box_backup').upload(baseBackup, new Blob(['sealed']), { contentType: 'application/json' });
	const walFolder = `${companyID}/wal/7000`;
	const piece = `${walFolder}/00000001-0000000001000000-0000000001000100`;
	await client.storage.from('box_backup').upload(piece, new Blob(['sealed']), { contentType: 'application/octet-stream' });
	const listed = await client.storage.from('box_backup').list(walFolder);
	const keptAt = listed.data?.[0]?.created_at ?? null;
	const follower = await boxOfPublicKey(client, publicKey);
	if (!follower || !keptAt) throw new Error('the follower and the piece it holds are in the record');
	const placement = await reportBoxShare(client, follower, null);
	await reportBoxShare(client, follower, { rankedAgainst: placement.followersDigest, keptThrough: keptAt, sharePieces: 1, heldPieces: 1, logPieces: 1 });
	return [piece, baseBackup];
}
