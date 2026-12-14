import { callCompanyApp, onCompanyEvent } from '$lib/host-bridge';
import { assetBucket, newUploadPath, pathOfAddress } from '$lib/file-store/address';
import { chunksOf, putInStore, TransferFailed, type TransferProgress } from '$lib/file-store/store';
import { projectURL, publishableKey, supabase } from '$lib/supabase';
import { supabaseMember } from '$lib/supabase-session';
import { transferThroughTheHost, type HostConnection } from './host-transfer';

export { TransferFailed, type TransferProgress };

export type ReadableCopy = { address: string; sizeBytes: number };

export const readableForSeconds = 60 * 60;

const hostConnection: HostConnection = { call: callCompanyApp, listen: onCompanyEvent };

async function accessToken(): Promise<string> {
	const { data } = await supabase().auth.getSession();
	const token = data.session?.access_token;
	if (!token) throw new TransferFailed(401, 'sign in first');
	return token;
}

export function readableCopyOf(result: unknown): ReadableCopy {
	const copy = result as { address?: unknown; sizeBytes?: unknown } | null;
	if (typeof copy?.address !== 'string' || copy.address === '') {
		throw new TransferFailed(502, 'the company computer copied the file and said nothing about where');
	}
	return { address: copy.address, sizeBytes: typeof copy.sizeBytes === 'number' ? copy.sizeBytes : 0 };
}

export async function copiedForReading(
	capability: string,
	body: Record<string, unknown>,
	onProgress?: TransferProgress
): Promise<ReadableCopy> {
	return readableCopyOf(await transferThroughTheHost(hostConnection, { capability, body }, onProgress));
}

export async function stagedInTheStore(file: Blob, contentType: string, onProgress?: TransferProgress): Promise<string> {
	const { companyID, memberID } = await supabaseMember();
	if (!companyID || !memberID) throw new TransferFailed(401, 'sign in first');
	const access = { projectURL: projectURL(), apiKey: publishableKey(), accessToken };
	const path = newUploadPath(companyID, memberID);
	await putInStore(access, path, { contentType, totalBytes: file.size, chunks: chunksOf(file) }, onProgress);
	return path;
}

export function takenThroughTheHost(capability: string, body: Record<string, unknown>): Promise<unknown> {
	return transferThroughTheHost(hostConnection, { capability, body });
}

export async function signedPathsForReading(paths: string[]): Promise<Map<string, string>> {
	const signed = await companyStore().createSignedUrls(paths, readableForSeconds);
	if (signed.error) throw new TransferFailed(403, signed.error.message);
	return new Map(signed.data.flatMap(({ path, signedUrl }) => (path && signedUrl ? [[path, signedUrl] as const] : [])));
}

function companyStore() {
	return supabase().storage.from(assetBucket);
}

export async function signedForReading(address: string, downloadAs?: string): Promise<string> {
	const path = pathOfAddress(projectURL(), address);
	if (!path) throw new TransferFailed(400, 'that copy is not in the company store');
	const signed = await companyStore().createSignedUrl(path, readableForSeconds, downloadAs ? { download: downloadAs } : undefined);
	if (signed.error || !signed.data?.signedUrl) {
		throw new TransferFailed(403, signed.error?.message ?? 'the store would not sign for this copy');
	}
	return signed.data.signedUrl;
}