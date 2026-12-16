import type { SupabaseClient } from './service-client.ts';

const bucket = 'asset';
const removedAtOnce = 100;

export type ReleaseHold = { company_id: string; reason: string; detail: string; first_held_at: string; last_held_at: string };

export async function letFilesGo(client: Pick<SupabaseClient, 'rpc' | 'storage'>): Promise<number> {
	const past = await client.rpc('files_past_their_time');
	if (past.error) throw new Error(`the files past their time could not be listed: ${past.error.message}`);
	const paths: string[] = past.data ?? [];
	for (let start = 0; start < paths.length; start += removedAtOnce) {
		const removed = await client.storage.from(bucket).remove(paths.slice(start, start + removedAtOnce));
		if (removed.error) throw new Error(`the store kept files past their time: ${removed.error.message}`);
	}
	return paths.length;
}

export async function releaseKeptFiles(client: Pick<SupabaseClient, 'rpc'>): Promise<number> {
	const released = await client.rpc('files_let_go_after_a_subscription');
	if (released.error) throw new Error(`the kept attachments whose time came could not be released: ${released.error.message}`);
	return released.data ?? 0;
}

export async function releaseHolds(client: Pick<SupabaseClient, 'rpc'>): Promise<ReleaseHold[]> {
	const holds = await client.rpc('file_release_holds');
	if (holds.error) throw new Error(`what holds kept attachments back could not be read: ${holds.error.message}`);
	return holds.data ?? [];
}
