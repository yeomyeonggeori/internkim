import type { SupabaseClient } from '@supabase/supabase-js';
import { withoutPrivateMetadata } from '../../../../../.dependency/blueclaw/chatd/src/picture/metadata.ts';
import { assetBucket, digestOf, newFilePath, newUploadPath, uploadFolder } from '$lib/file-store/address';
import { companyPictureFormats, isCompanyPictureFormat, largestPictureACompanyCanHave } from '$lib/company/company-picture';
import { isKeptPictureFormat, keptPictureFormats, largestKeptPictureBytes } from '$lib/profile/member-picture';
import { AccessRefused, InputRefused, RecordMoved, ServiceUnanswered, refusalOfPostgresError } from './refusal';

export type PictureOwner = { caller: SupabaseClient; record: SupabaseClient; companyID: string; memberID: string };

type AcceptedPicture = { isFormat: (contentType: string) => boolean; formats: string[]; largestBytes: number };

type PictureUpload = { storagePath: string; contentType: string; bytes: Uint8Array<ArrayBuffer>; digest: string };

const companyPicture: AcceptedPicture = { isFormat: isCompanyPictureFormat, formats: companyPictureFormats, largestBytes: largestPictureACompanyCanHave };
const memberPicture: AcceptedPicture = { isFormat: isKeptPictureFormat, formats: keptPictureFormats, largestBytes: largestKeptPictureBytes };

export async function pictureUploadPlace({ caller, companyID, memberID }: Omit<PictureOwner, 'record'>): Promise<{ storagePath: string; uploadURL: string }> {
	const storagePath = newUploadPath(companyID, memberID);
	const { data, error } = await caller.storage.from(assetBucket).createSignedUploadUrl(storagePath);
	if (error) throw new AccessRefused(`the store gives this member no place for a picture: ${error.message}`);
	return { storagePath, uploadURL: data.signedUrl };
}

export async function companyPictureKeptFrom(owner: PictureOwner, storagePath: string): Promise<string> {
	return keptAsFile(owner, await pictureUploadOf(owner, storagePath, companyPicture));
}

export async function keepMemberPicture(owner: PictureOwner, storagePath: string): Promise<boolean> {
	const upload = await pictureUploadOf(owner, storagePath, memberPicture);
	if ((await digestOfThePictureShown(owner)) === upload.digest) {
		await removeUpload(owner, storagePath);
		return false;
	}
	const { data, error } = await owner.caller.rpc('member_picture_keep', { picture_path: await keptAsFile(owner, upload) });
	if (error) throw refusalOfPostgresError(error);
	return data === true;
}

async function pictureUploadOf({ record, companyID, memberID }: PictureOwner, storagePath: string, accepted: AcceptedPicture): Promise<PictureUpload> {
	if (!storagePath.startsWith(`${uploadFolder(companyID, memberID)}/`)) {
		throw new InputRefused('a picture is named by the storagePath its own uploader was given');
	}
	const store = record.storage.from(assetBucket);
	const held = await store.info(storagePath);
	if (held.error) throw new RecordMoved(`nothing is kept at ${storagePath} yet: PUT the picture to the uploadURL it was given with first`);
	const { size = 0, contentType = '' } = held.data;
	if (size === 0) throw new InputRefused('this picture is empty');
	if (size > accepted.largestBytes) throw new InputRefused(`this picture is ${size} bytes, over the ${accepted.largestBytes} one may be`);
	if (!accepted.isFormat(contentType)) {
		throw new InputRefused(`a picture is one of ${accepted.formats.join(', ')}, sent as its Content-Type`);
	}
	const picture = await store.download(storagePath);
	if (picture.error) throw new ServiceUnanswered(picture.error.message);
	const { bytes } = withoutPrivateMetadata(new Uint8Array(await picture.data.arrayBuffer()));
	return { storagePath, contentType, bytes, digest: await digestOf(bytes) };
}

async function keptAsFile(owner: PictureOwner, { storagePath, contentType, bytes, digest }: PictureUpload): Promise<string> {
	const path = newFilePath(owner.companyID);
	const kept = await owner.record.storage.from(assetBucket).upload(path, bytes, { contentType });
	if (kept.error) throw new ServiceUnanswered(kept.error.message);
	await removeUpload(owner, storagePath);
	const { error } = await owner.record.from('file').insert({ path, digest });
	if (error) throw refusalOfPostgresError(error);
	return path;
}

async function removeUpload({ record }: PictureOwner, storagePath: string): Promise<void> {
	const { error } = await record.storage.from(assetBucket).remove([storagePath]);
	if (error) throw new ServiceUnanswered(error.message);
}

async function digestOfThePictureShown({ record, memberID }: PictureOwner): Promise<string> {
	const { data, error } = await record
		.from('member')
		.select('shown:file!member_profile_image_is_a_file(digest)')
		.eq('id', memberID)
		.single<{ shown: { digest: string } | null }>();
	if (error) throw refusalOfPostgresError(error);
	return data.shown?.digest ?? '';
}
