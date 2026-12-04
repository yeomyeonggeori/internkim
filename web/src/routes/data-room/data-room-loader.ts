import { invokeTool } from '$lib/public-api-call';
import type { DataRoomDocument } from '$lib/data-room/browser';
import { dataRoomCompanySchema, type DataRoomCompany } from '$lib/data-room/company';
import { dataRoomRequest } from '$lib/data-room/guest';
import { companyDocumentListResultSchema, dataRoomGetResultSchema } from '$lib/data-room/schemas';
import {
	dataRoomInFlightPreload,
	getDataRoomSnapshot,
	setDataRoomSnapshot,
	type DataRoomRoom,
	type DataRoomSnapshot
} from './data-room-cache';

export function fetchDataRoom(): Promise<DataRoomRoom> {
	return invokeTool('dataroom_get', {}).then((answer) => dataRoomGetResultSchema.parse(answer));
}

export function fetchDataRoomDocuments(): Promise<DataRoomDocument[]> {
	return invokeTool('company_document_list', {}).then(
		(answer) => companyDocumentListResultSchema.parse(answer).documents
	);
}

export function fetchDataRoomCompany(): Promise<DataRoomCompany> {
	return dataRoomRequest('/api/v1/data-room/company').then((answer) => dataRoomCompanySchema.parse(answer));
}

export function preloadDataRoom(scope: string): void {
	if (!scope || getDataRoomSnapshot(scope)) return;
	void dataRoomInFlightPreload.start(scope, async (): Promise<DataRoomSnapshot | null> => {
		try {
			const [room, documents, company] = await Promise.all([
				fetchDataRoom(),
				fetchDataRoomDocuments(),
				fetchDataRoomCompany()
			]);
			const snapshot: DataRoomSnapshot = { room, documents, company };
			if (!getDataRoomSnapshot(scope)) setDataRoomSnapshot(scope, snapshot);
			return snapshot;
		} catch {
			return null;
		}
	});
}
