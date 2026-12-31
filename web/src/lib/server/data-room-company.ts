import { error } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { storedCompanySchema, type DataRoomCompany } from '$lib/data-room/company';
import type { CompanyActivity, StoredActivity } from '$lib/data-room/activity';
import { assetBucket, readableForSeconds } from '$lib/file-store/address';

const thumbnailSide = 8;
const largestThumbnailBytes = 4096;
const logoSide = 96;

type Answer = { data: unknown; error: { message: string } | null };

export async function companyShownTo(
	caller: SupabaseClient,
	companyID: string,
	service: SupabaseClient,
	includesActivity = true
): Promise<DataRoomCompany> {
	return shownCompany(await caller.rpc('data_room_company', { target_company: companyID }), service, includesActivity);
}

export async function companyShownToCircle(
	caller: SupabaseClient,
	companyID: string,
	circleID: string,
	service: SupabaseClient,
	includesActivity: boolean
): Promise<DataRoomCompany> {
	return shownCompany(await caller.rpc('data_room_circle_company', { target_company: companyID, target_circle: circleID }), service, includesActivity);
}

export async function websiteShownTo(caller: SupabaseClient, companyID: string): Promise<string | undefined> {
	const { data, error: refusal } = await caller.rpc('data_room_company', { target_company: companyID });
	if (refusal) error(502, 'the company could not be read');
	return storedCompanySchema.parse(data).profile.website;
}

async function shownCompany({ data, error: refusal }: Answer, service: SupabaseClient, includesActivity: boolean): Promise<DataRoomCompany> {
	if (refusal) error(502, 'the company could not be read');
	const { activity, logoPath, ...company } = storedCompanySchema.parse(data);
	const logo = logoPath ? await readableLogoURL(service, logoPath) : undefined;
	const shown = { ...company, ...(logo ? { logo } : {}) };
	if (!activity || !includesActivity) return shown;
	return { ...shown, activity: await withThumbnails(activity, service) };
}

async function readableLogoURL(service: SupabaseClient, logoPath: string): Promise<string | undefined> {
	const { data } = await service.storage.from(assetBucket).createSignedUrl(logoPath, readableForSeconds, {
		transform: { width: logoSide, height: logoSide, resize: 'contain' }
	});
	return data?.signedUrl;
}

async function withThumbnails(activity: StoredActivity, service: SupabaseClient): Promise<CompanyActivity> {
	const people = await Promise.all(
		Object.entries(activity.people).map(async ([key, person]) => {
			const image = person.picture ? await thumbnailOf(service, person.picture) : undefined;
			return [key, image ? { name: person.name, image } : { name: person.name }] as const;
		})
	);
	return { ...activity, people: Object.fromEntries(people) };
}

async function thumbnailOf(service: SupabaseClient, picturePath: string): Promise<string | undefined> {
	const { data } = await service.storage.from('asset').download(picturePath, {
		transform: { width: thumbnailSide, height: thumbnailSide, resize: 'cover' }
	});
	if (!data || data.size > largestThumbnailBytes || !data.type.startsWith('image/')) return undefined;
	const bytes = new Uint8Array(await data.arrayBuffer());
	return `data:${data.type};base64,${btoa(String.fromCharCode(...bytes))}`;
}
