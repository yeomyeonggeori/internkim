import type { SupabaseClient } from '@supabase/supabase-js';
import { assetBucket } from '$lib/file-store/address';
import { refusalOfServiceError } from './refusal';

export type UploadPlace = { storagePath: string; uploadURL: string };

export async function uploadPlaceAt(caller: SupabaseClient, storagePath: string, options?: { upsert: boolean }): Promise<UploadPlace> {
	const { data, error } = await caller.storage.from(assetBucket).createSignedUploadUrl(storagePath, options);
	if (error) throw refusalOfServiceError(error);
	return { storagePath, uploadURL: data.signedUrl };
}
