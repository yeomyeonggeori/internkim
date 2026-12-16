import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { environmentOf } from '$lib/server/agent-request';
import { callingMember } from '$lib/server/member-request';
import { documentFileResponse } from '$lib/server/data-room-file';
import { companyShownToCircle } from '$lib/server/data-room-company';
import { dataRoomPlane } from '$lib/server/data-room-link-request';
import { previewedDataRoomSchema, sharedDocumentColumns } from '$lib/data-room/schemas';
import { withOriginalExtension } from '$lib/data-room/storage-path';
import type { RequestHandler } from './$types';

const circleIDSchema = z.string().min(1).max(64);
const codesSchema = z.array(z.string()).nullable();

export const GET: RequestHandler = async ({ request, platform, params, url }) => {
	if (!circleIDSchema.safeParse(params.circleID).success) error(404, 'circle not found');
	const environment = environmentOf(platform);
	const member = await callingMember(request, environment);
	const codes = await categoriesTheCircleShows(member.caller, member.companyID, params.circleID);
	const canDownload = url.searchParams.get('canDownload') === '1' && (await circleMayDownload(member.caller, member.companyID, params.circleID));
	const documentID = url.searchParams.get('documentID');
	if (documentID) {
		return documentFileResponse(
			{ caller: member.caller, companyID: member.companyID, url, categoryCodes: codes, viewer: `Preview ${member.email}`, mayDownload: canDownload },
			documentID
		);
	}
	const [categories, documents, company] = await Promise.all([
		member.caller.from('data_room_category').select('code,parent,name,name_ko,description,slug')
			.eq('company_id', member.companyID).order('position'),
		member.caller.from('company_document').select(sharedDocumentColumns)
			.eq('company_id', member.companyID).in('category_code', codes).order('created_at', { ascending: false }),
		companyShownToCircle(member.caller, member.companyID, params.circleID, dataRoomPlane(environment))
	]);
	if (categories.error || documents.error) error(502, 'the data room could not be read');
	return json(
		previewedDataRoomSchema.parse({
			categories: categories.data,
			documents: documents.data.map(withOriginalExtension),
			company,
			canDownload,
			viewer: null
		}),
		{ headers: { 'Cache-Control': 'no-store' } }
	);
};

async function categoriesTheCircleShows(caller: SupabaseClient, companyID: string, circleID: string): Promise<string[]> {
	const { data, error: refusal } = await caller.rpc('data_room_circle_categories', { target_company: companyID, target_circle: circleID });
	if (refusal) error(502, 'the circle could not be read');
	const codes = codesSchema.parse(data);
	if (!codes) error(403, 'this circle reads more than you may share');
	return codes;
}

async function circleMayDownload(caller: SupabaseClient, companyID: string, circleID: string): Promise<boolean> {
	const { data, error: refusal } = await caller.rpc('data_room_shareable_circles', { target_company: companyID, download: true });
	if (refusal) error(502, 'the circle could not be read');
	return z.array(z.string()).parse(data).includes(circleID);
}
