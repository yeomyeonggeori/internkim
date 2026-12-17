import type { SupabaseClient } from '@supabase/supabase-js';
import { assetBucket } from '$lib/file-store/address';

const readableForSeconds = 60 * 60 * 24;

export async function pictureURLOfMember(client: SupabaseClient, memberID: string): Promise<string> {
	if (!memberID) return '';

	const member = await client
		.from('member')
		.select('profile_image')
		.eq('id', memberID)
		.maybeSingle<{ profile_image: string | null }>();
	if (member.error) throw new Error(member.error.message);

	const path = member.data?.profile_image ?? '';
	if (!path) return '';

	const signed = await client.storage.from(assetBucket).createSignedUrl(path, readableForSeconds);
	if (signed.error) return '';
	return signed.data?.signedUrl ?? '';
}

const colleaguePictureReadableForSeconds = 60;

export async function colleaguePictureAddress(caller: SupabaseClient, companyID: string, memberID: string): Promise<string> {
	const member = await caller
		.from('member')
		.select('profile_image')
		.eq('id', memberID)
		.eq('company_id', companyID)
		.maybeSingle<{ profile_image: string | null }>();
	if (member.error) throw new Error(`the picture of member ${memberID} could not be read: ${member.error.message}`);

	const path = member.data?.profile_image ?? '';
	if (!path) return '';

	const signed = await caller.storage.from(assetBucket).createSignedUrl(path, colleaguePictureReadableForSeconds);
	if (signed.error) throw new Error(`the picture at ${path} could not be signed: ${signed.error.message}`);
	return signed.data.signedUrl;
}
