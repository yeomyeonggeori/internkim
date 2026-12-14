import { invokeTool } from '$lib/public-api-call';
import type { DataRoomDocument } from '$lib/data-room/browser';
import { dataRoomCompanySchema, type DataRoomCompany } from '$lib/data-room/company';
import { dataRoomRequest } from '$lib/data-room/guest';
import { companyDocumentListResultSchema, dataRoomGetResultSchema } from '$lib/data-room/schemas';
import { dataRoomReads, getDataRoomSnapshot, setDataRoomSnapshot, type DataRoomRoom } from './data-room-cache';

export function readDataRoom(scope: string): Promise<DataRoomRoom> {
	return dataRoomReads.room.start(scope, () =>
		invokeTool('dataroom_get', {}).then((answer) => dataRoomGetResultSchema.parse(answer))
	);
}

export function readDataRoomDocuments(scope: string): Promise<DataRoomDocument[]> {
	return dataRoomReads.documents.start(scope, () =>
		invokeTool('company_document_list', {}).then((answer) => companyDocumentListResultSchema.parse(answer).documents)
	);
}

export function readDataRoomCompany(scope: string): Promise<DataRoomCompany> {
	return dataRoomReads.company.start(scope, () =>
		dataRoomRequest('/api/v1/data-room/company').then((answer) => dataRoomCompanySchema.parse(answer))
	);
}

async function rememberDataRoom(scope: string): Promise<void> {
	const [room, documents, company] = await Promise.all([
		readDataRoom(scope),
		readDataRoomDocuments(scope),
		readDataRoomCompany(scope)
	]);
	if (!getDataRoomSnapshot(scope)) setDataRoomSnapshot(scope, { room, documents, company });
}

export function preloadDataRoom(scope: string): void {
	if (!scope || getDataRoomSnapshot(scope)) return;
	rememberDataRoom(scope).catch(() => undefined);
}
