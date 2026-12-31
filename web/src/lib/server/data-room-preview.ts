import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { previewedDataRoomSchema, sharedDocumentColumns } from '$lib/data-room/schemas';
import { withOriginalExtension } from '$lib/data-room/storage-path';
import { companyShownToCircle } from './data-room-company';

export type PreviewedDataRoom = z.infer<typeof previewedDataRoomSchema>;

type PreviewAsked = {
	caller: SupabaseClient;
	service: SupabaseClient;
	companyID: string;
	circleID: string;
	categoryCodes: string[];
	canDownload: boolean;
	includesActivity?: boolean;
};

const circleIDsSchema = z.array(z.string());

export async function categoriesTheCircleShows(caller: SupabaseClient, companyID: string, circleID: string): Promise<string[] | null> {
	const { data, error } = await caller.rpc('data_room_circle_categories', { target_company: companyID, target_circle: circleID });
	if (error) throw new Error(`the categories of circle ${circleID} could not be read: ${error.message}`);
	return circleIDsSchema.nullable().parse(data);
}

export async function circleMayDownload(caller: SupabaseClient, companyID: string, circleID: string): Promise<boolean> {
	const { data, error } = await caller.rpc('data_room_shareable_circles', { target_company: companyID, download: true });
	if (error) throw new Error(`the circles that may download could not be read: ${error.message}`);
	return circleIDsSchema.parse(data).includes(circleID);
}

export async function previewedRoom({ caller, service, companyID, circleID, categoryCodes, canDownload, includesActivity = true }: PreviewAsked): Promise<PreviewedDataRoom> {
	const [categories, documents, company] = await Promise.all([
		caller.from('data_room_category').select('code,parent,name,name_ko,description,slug')
			.eq('company_id', companyID).order('position'),
		caller.from('company_document').select(sharedDocumentColumns)
			.eq('company_id', companyID).in('category_code', categoryCodes).order('created_at', { ascending: false }),
		companyShownToCircle(caller, companyID, circleID, service, includesActivity)
	]);
	const refusal = categories.error ?? documents.error;
	if (refusal) throw new Error(`the data room could not be read: ${refusal.message}`);
	return previewedDataRoomSchema.parse({
		categories: categories.data,
		documents: documents.data?.map(withOriginalExtension),
		company,
		canDownload,
		viewer: null
	});
}
