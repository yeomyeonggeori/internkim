import { callCompanyApp } from '$lib/host-bridge';
import { assetBucket, newUploadPath } from '$lib/file-store/address';
import { chunksOf, putInStore, TransferFailed, type TransferProgress } from '$lib/file-store/store';
import { projectURL, publishableKey, supabase } from '$lib/supabase';
import { supabaseMember } from '$lib/supabase-session';
import { transferThroughTheHost } from './host-transfer';

export { TransferFailed, type TransferProgress };

export const readableForSeconds = 60 * 60;

async function accessToken(): Promise<string> {
	const { data } = await supabase().auth.getSession();
	const token = data.session?.access_token;
	if (!token) throw new TransferFailed(401, 'sign in first');
	return token;
}

export async function openedThroughTheHost(
	capability: string,
	body: Record<string, unknown>,
	onProgress?: TransferProgress
): Promise<string> {
	const { address } = await transferThroughTheHost(callCompanyApp, { capability, body }, onProgress);
	if (typeof address === 'string' && address !== '') return address;
	throw new TransferFailed(502, 'the company computer copied the file and said nothing about where');
}

export async function stagedInTheStore(file: Blob, contentType: string, onProgress?: TransferProgress): Promise<string> {
	const { companyID, memberID } = await supabaseMember();
	if (!companyID || !memberID) throw new TransferFailed(401, 'sign in first');
	const access = { projectURL: projectURL(), apiKey: publishableKey(), accessToken };
	const path = newUploadPath(companyID, memberID);
	const filename = file instanceof File ? file.name : undefined;
	await putInStore(access, path, { contentType, totalBytes: file.size, chunks: chunksOf(file), filename }, onProgress);
	return path;
}

export function takenThroughTheHost(capability: string, body: Record<string, unknown>): Promise<unknown> {
	return transferThroughTheHost(callCompanyApp, { capability, body });
}

export async function signedPathsForReading(paths: string[]): Promise<Map<string, string>> {
	const signed = await supabase().storage.from(assetBucket).createSignedUrls(paths, readableForSeconds);
	if (signed.error) throw new TransferFailed(403, signed.error.message);
	return new Map(signed.data.flatMap(({ path, signedUrl }) => (path && signedUrl ? [[path, signedUrl] as const] : [])));
}
