import { z } from 'zod';
import { digestOf, newUploadPath } from '$lib/file-store/address';
import { chunksOf, putInStore, type StoreAccess } from '$lib/file-store/store';
import type { PublicAPIPermission } from '$lib/public-api-permission';
import type { Environment } from '$lib/server/agent-request';
import type { ControlPlaneCredentials } from '$lib/server/control-plane';
import type { CallingMember } from '$lib/server/member-request';
import { callCompany, type CompanyAnswer, type CompanyCallEnvironment } from './company-call';

export const materialiseCapability = 'person.api.file';
export const filenameParameter = 'filename';

// Supabase Storage accepts 50 MB for one object by default.
export const largestFileAnAttachmentCanBe = 25 * 1024 * 1024;

const defaultContentType = 'application/octet-stream';

export function assetStoreCredentialsOf(environment: Record<string, string | undefined>): ControlPlaneCredentials {
	return {
		projectURL: environment.SUPABASE_URL ?? '',
		serviceRoleKey: environment.SUPABASE_SECRET_KEY ?? ''
	};
}

export function mayWriteAFile(permission: PublicAPIPermission): boolean {
	return permission !== 'read';
}

export function contentTypeOffered(request: Request): string {
	return request.headers.get('Content-Type')?.trim() || defaultContentType;
}

export function filenameOffered(url: URL): string {
	return url.searchParams.get(filenameParameter)?.trim() ?? '';
}

export function oversizeRefusal(sizeBytes: number): string | null {
	if (sizeBytes <= largestFileAnAttachmentCanBe) return null;
	return `this file is ${sizeBytes} bytes, over the ${largestFileAnAttachmentCanBe} this API keeps`;
}

export function sizeTheHeaderClaims(request: Request): number | null {
	const written = request.headers.get('Content-Length')?.trim();
	if (!written) return null;
	const claimed = Number(written);
	if (!Number.isInteger(claimed) || claimed < 0) return null;
	return claimed;
}

export type FileToMaterialise = {
	bytes: Uint8Array<ArrayBuffer>;
	contentType: string;
	filename: string;
};

const materialisedSchema = z.object({ file: z.object({ path: z.string(), sizeBytes: z.number() }) });

export type KeptForTheMember = { object: string; filename: string; digest: string };

export async function keptForTheMember(
	environment: Environment,
	member: Pick<CallingMember, 'companyID' | 'memberID'>,
	file: FileToMaterialise
): Promise<KeptForTheMember> {
	const object = newUploadPath(member.companyID, member.memberID);
	const digest = await digestOf(file.bytes);
	const filename = file.filename || digest + extensionOf(file.contentType);
	await putInStore(serverAccessOf(environment), object, {
		contentType: file.contentType,
		totalBytes: file.bytes.byteLength,
		chunks: chunksOf(file.bytes),
		filename
	});
	return { object, filename, digest };
}

export async function materialisedInTheWorkspace(
	environment: CompanyCallEnvironment & Environment,
	member: Pick<CallingMember, 'companyID' | 'memberID' | 'email' | 'permission'>,
	file: FileToMaterialise
): Promise<CompanyAnswer> {
	const { object, filename, digest } = await keptForTheMember(environment, member, file);
	const answer = await callCompany(environment, member.companyID, materialiseCapability, {
		requester: member.email,
		permission: member.permission,
		object,
		filename
	});
	const materialised = materialisedSchema.safeParse(answer.body);
	if (!materialised.success) return answer;
	return { ...answer, body: { file: { ...materialised.data.file, digest, contentType: file.contentType } } };
}

function serverAccessOf(environment: Environment): StoreAccess {
	const { projectURL, serviceRoleKey } = assetStoreCredentialsOf(environment);
	return { projectURL, apiKey: serviceRoleKey, accessToken: async () => serviceRoleKey };
}

const extensions: Record<string, string> = {
	'image/png': '.png',
	'image/jpeg': '.jpg',
	'image/gif': '.gif',
	'image/webp': '.webp',
	'image/svg+xml': '.svg',
	'image/heic': '.heic',
	'image/heif': '.heif'
};

function extensionOf(contentType: string): string {
	return extensions[contentType.split(';')[0].trim().toLowerCase()] ?? '';
}
