export const assetBucket = 'asset';

export const readableForSeconds = 60 * 60;

export function downloadAddressOf(source: string, filename: string): string {
	const address = new URL(source);
	if (address.protocol !== 'https:' && address.protocol !== 'http:') return source;
	address.searchParams.set('download', filename);
	return address.toString();
}

export const guestReadableForSeconds = 60;

export const colleaguePictureReadableForSeconds = 60;

const lifetimeUnits = [
	{ seconds: 60 * 60, name: 'hour' },
	{ seconds: 60, name: 'minute' },
	{ seconds: 1, name: 'second' }
];

export function lifetimeInWords(seconds: number): string {
	const unit = lifetimeUnits.find((candidate) => seconds % candidate.seconds === 0) ?? { seconds: 1, name: 'second' };
	const count = seconds / unit.seconds;
	return count === 1 ? `one ${unit.name}` : `${count} ${unit.name}s`;
}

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
