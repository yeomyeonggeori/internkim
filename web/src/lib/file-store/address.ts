export const assetBucket = 'asset';

export const readableForSeconds = 60 * 60;

const objectPrefix = `/storage/v1/object/${assetBucket}/`;

export const digestPattern = /^[0-9a-f]{64}$/;

export function uploadFolder(companyID: string, memberID: string): string {
	return `${companyID}/person/${memberID}/upload`;
}

export function newUploadPath(companyID: string, memberID: string): string {
	return `${uploadFolder(companyID, memberID)}/${crypto.randomUUID()}`;
}

export function newFilePath(companyID: string): string {
	return `${companyID}/file/${crypto.randomUUID()}`;
}

export function objectAddress(projectURL: string, path: string): string {
	return `${projectURL.replace(/\/+$/, '')}${objectPrefix}${path}`;
}

export async function digestOf(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
