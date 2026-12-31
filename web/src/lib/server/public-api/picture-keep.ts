import type { SupabaseClient } from '@supabase/supabase-js';
import { withoutPrivateMetadata } from '../../../../../.dependency/blueclaw/chatd/src/picture/metadata.ts';
import { assetBucket, digestOf, newFilePath, newUploadPath, uploadFolder } from '$lib/file-store/address';
import { companyPictureFormats, isCompanyPictureFormat, largestPictureACompanyCanHave } from '$lib/company/company-picture';
import {
	isKeptPictureFormat,
	isPictureFormatEveryBrowserShows,
	keptPictureFormats,
	largestKeptPictureBytes,
	pictureFormatsEveryBrowserShows
} from '$lib/profile/member-picture';
import { InputRefused, RecordMoved, ServiceUnanswered, refusalOfPostgresError } from './refusal';
import { uploadPlaceAt, type UploadPlace } from './upload-place';

export type PictureOwner = { caller: SupabaseClient; record: SupabaseClient; companyID: string; memberID: string };

type AcceptedPicture = { isFormat: (contentType: string) => boolean; formats: string[]; largestBytes: number };

export type PictureUpload = { contentType: string; bytes: Uint8Array<ArrayBuffer>; digest: string };

const companyPicture: AcceptedPicture = { isFormat: isCompanyPictureFormat, formats: companyPictureFormats, largestBytes: largestPictureACompanyCanHave };
const memberPicture: AcceptedPicture = { isFormat: isKeptPictureFormat, formats: keptPictureFormats, largestBytes: largestKeptPictureBytes };
const pictureEveryBrowserShows: AcceptedPicture = { ...memberPicture, isFormat: isPictureFormatEveryBrowserShows, formats: pictureFormatsEveryBrowserShows };

export function pictureUploadPlace({ caller, companyID, memberID }: Omit<PictureOwner, 'record'>): Promise<UploadPlace> {
	return uploadPlaceAt(caller, newUploadPath(companyID, memberID));
}

export async function companyPictureKeptFrom(owner: PictureOwner, storagePath: string): Promise<string> {
	const path = await keptAsFile(owner, await pictureUploadOf(owner, storagePath, companyPicture));
	await removeUpload(owner, storagePath);
	return path;
}

export async function keepMemberPicture(owner: PictureOwner, storagePath: string): Promise<boolean> {
	const isChanged = await showMemberPicture(owner, await pictureUploadOf(owner, storagePath, memberPicture));
	await removeUpload(owner, storagePath);
	return isChanged;
}

export function uploadedPictureEveryBrowserShows(owner: PictureOwner, storagePath: string): Promise<PictureUpload> {
	return pictureUploadOf(owner, storagePath, pictureEveryBrowserShows);
}

export async function showMemberPicture(owner: PictureOwner, picture: PictureUpload): Promise<boolean> {
	if ((await digestOfThePictureShown(owner)) === picture.digest) return false;
	const { data, error } = await owner.caller.rpc('member_picture_keep', { picture_path: await keptAsFile(owner, picture) });
	if (error) throw refusalOfPostgresError(error);
	return data === true;
}

export async function stagedForTheMessenger({ record, companyID, memberID }: PictureOwner, { bytes, contentType }: PictureUpload): Promise<string> {
	const path = newUploadPath(companyID, memberID);
	const staged = await record.storage.from(assetBucket).upload(path, bytes, { contentType });
	if (staged.error) throw new ServiceUnanswered(staged.error.message);
	return path;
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
	return { contentType, bytes, digest: await digestOf(bytes) };
}

async function keptAsFile(owner: PictureOwner, { contentType, bytes, digest }: PictureUpload): Promise<string> {
	const path = newFilePath(owner.companyID);
	const kept = await owner.record.storage.from(assetBucket).upload(path, bytes, { contentType });
	if (kept.error) throw new ServiceUnanswered(kept.error.message);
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
