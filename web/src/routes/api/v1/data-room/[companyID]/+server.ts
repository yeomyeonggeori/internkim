import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { environmentOf } from '$lib/server/agent-request';
import { dataRoomCaller } from '$lib/server/data-room-request';
import { companyShownTo } from '$lib/server/data-room-company';
import { controlPlane } from '$lib/server/control-plane';
import { dataRoomPlane } from '$lib/server/data-room-link-request';
import { documentFileResponse } from '$lib/server/data-room-file';
import { sharedDataRoomSchema, sharedDocumentColumns } from '$lib/data-room/schemas';
import { withOriginalExtension } from '$lib/data-room/storage-path';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, platform, params, url }) => {
	if (!z.guid().safeParse(params.companyID).success) error(404, 'data room not found');
	const environment = environmentOf(platform);
	const { caller, viewerEmail } = await dataRoomCaller(request, environment);
	const documentID = url.searchParams.get('documentID');
	if (documentID) {
		return documentFileResponse({ caller, companyID: params.companyID, url, viewer: viewerEmail ?? 'Public share', mayDownload: true }, documentID);
	}
	const [categories, documents, company] = await Promise.all([
		caller.from('data_room_category').select('code,parent,name,name_ko,description,slug')
			.eq('company_id', params.companyID).order('position'),
		caller.from('company_document').select(sharedDocumentColumns)
			.eq('company_id', params.companyID).not('category_code', 'is', null).order('created_at', { ascending: false }),
		companyShownTo(caller, params.companyID, controlPlane(dataRoomPlane(environment)))
	]);
	if (categories.error || documents.error) error(502, 'the data room could not be read');
	return json(sharedDataRoomSchema.parse({ categories: categories.data, documents: documents.data.map(withOriginalExtension), company, viewer: viewerEmail }));
};
