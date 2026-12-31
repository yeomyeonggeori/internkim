import type { z } from 'zod';
import { companyShownTo } from '$lib/server/data-room-company';
import { categoriesTheCircleShows, circleMayDownload, previewedRoom } from '$lib/server/data-room-preview';
import { companyAnswerOf, type CompanyAnswer } from '$lib/data-room/company-answer';
import type { dataRoomCompanyGetInputSchema, dataRoomPreviewGetInputSchema, dataRoomPreviewGetResultSchema } from '../catalog/data-room-shown';
import { AccessRefused } from '../refusal';
import type { RecordContext } from './company';

export async function dataRoomCompanyGet(
	{ caller, companyID, accountDirectory }: RecordContext,
	{ includeActivity }: z.infer<typeof dataRoomCompanyGetInputSchema>
): Promise<CompanyAnswer> {
	return companyAnswerOf(await companyShownTo(caller, companyID, accountDirectory, includeActivity === true));
}

export async function dataRoomPreviewGet(
	{ caller, companyID, accountDirectory }: RecordContext,
	{ circleID, canDownload, includeActivity }: z.infer<typeof dataRoomPreviewGetInputSchema>
): Promise<z.infer<typeof dataRoomPreviewGetResultSchema>> {
	const categoryCodes = await categoriesTheCircleShows(caller, companyID, circleID);
	if (!categoryCodes) throw new AccessRefused('this circle reads more than you may share');
	const room = await previewedRoom({
		caller,
		service: accountDirectory,
		companyID,
		circleID,
		categoryCodes,
		canDownload: canDownload === true && (await circleMayDownload(caller, companyID, circleID)),
		includesActivity: includeActivity === true
	});
	return { ...room, company: companyAnswerOf(room.company) };
}
