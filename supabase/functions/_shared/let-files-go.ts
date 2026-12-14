import type { SupabaseClient } from './service-client.ts';

const bucket = 'asset';
const removedAtOnce = 100;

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
