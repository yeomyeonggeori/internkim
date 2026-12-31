import { error, json, type Cookies } from '@sveltejs/kit';
import { z } from 'zod';
import { environmentOf } from '$lib/server/agent-request';
import {
	dataRoomCookieName,
	dataRoomPlane,
	dataRoomLinkCaller,
	unlockDataRoomLink
} from '$lib/server/data-room-link-request';
import { dataRoomUnlockSchema } from '$lib/data-room/links';
import { sharedDataRoomLinkSchema, sharedDocumentColumns } from '$lib/data-room/schemas';
import { documentFileResponse } from '$lib/server/data-room-file';
import { companyShownTo } from '$lib/server/data-room-company';
import { controlPlane } from '$lib/server/control-plane';
import { withOriginalExtension } from '$lib/data-room/storage-path';
import { guestReadableForSeconds } from '$lib/file-store/address';
import type { RequestHandler } from './$types';

type DataRoomLinkRequest = Pick<
	Parameters<RequestHandler>[0],
	'request' | 'params' | 'platform' | 'url' | 'getClientAddress'
> & {
	cookies: Pick<Cookies, 'get' | 'set'>;
};

export const POST = async ({
	request,
	params,
	platform,
	cookies,
	url,
	getClientAddress
}: DataRoomLinkRequest) => {
	if (!z.string().uuid().safeParse(params.linkID).success) error(404, 'share link not found');
	if (request.headers.get('origin') !== url.origin)
		error(403, 'use the share page to open this link');
	const input = dataRoomUnlockSchema.safeParse(await request.json().catch(() => null));
	if (!input.success) error(400, 'enter six digits and acknowledge the notice');
	const token = await unlockDataRoomLink(
		dataRoomPlane(environmentOf(platform)),
		params.linkID,
		input.data.accessCode,
		input.data.noticeVersion,
		getClientAddress()
	);
	cookies.set(dataRoomCookieName, token.accessToken, {
		httpOnly: true,
		secure: url.protocol === 'https:',
		sameSite: 'strict',
		path: `/api/v1/data-room/links/${params.linkID}`,
		expires: new Date(token.expiresAt * 1000)
	});
	return json({ opened: true }, { headers: { 'Cache-Control': 'no-store' } });
};

export const GET = async ({ params, platform, cookies, url }: DataRoomLinkRequest) => {
	if (!z.string().uuid().safeParse(params.linkID).success) error(404, 'share link not found');
	const plane = dataRoomPlane(environmentOf(platform));
	const { caller, companyID, expiresAt, canDownload, label } = await dataRoomLinkCaller(
		plane,
		params.linkID,
		cookies.get(dataRoomCookieName)
	);
	const documentID = url.searchParams.get('documentID');
	if (documentID) {
		return documentFileResponse(
			{
				caller,
				companyID,
				url,
				viewer: `Shared link ${params.linkID.slice(0, 8)}`,
				mayDownload: canDownload,
				readableSeconds: Math.max(1, Math.min(guestReadableForSeconds, Math.floor((expiresAt - Date.now()) / 1000)))
			},
			documentID
		);
	}
	const [categories, documents, company] = await Promise.all([
		caller
			.from('data_room_category')
			.select('code,parent,name,name_ko,description,slug')
			.eq('company_id', companyID)
			.order('position'),
		caller
			.from('company_document')
			.select(sharedDocumentColumns)
			.eq('company_id', companyID)
			.not('category_code', 'is', null)
			.order('created_at', { ascending: false }),
		companyShownTo(caller, companyID, controlPlane(plane))
	]);
	if (categories.error || documents.error) error(502, 'the data room could not be read');
	return json(
		sharedDataRoomLinkSchema.parse({
			categories: categories.data,
			documents: documents.data.map(withOriginalExtension),
			company,
			canDownload,
			expiresAt: new Date(expiresAt).toISOString(),
			viewer: label
		}),
		{ headers: { 'Cache-Control': 'no-store' } }
	);
};
