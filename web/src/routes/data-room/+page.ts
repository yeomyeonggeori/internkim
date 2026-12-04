import { browser } from '$app/environment';
import { invokeTool } from '$lib/public-api-call';
import { dataRoomCompanySchema } from '$lib/data-room/company';
import { dataRoomRequest } from '$lib/data-room/guest';
import { companyDocumentListResultSchema, dataRoomGetResultSchema } from '$lib/data-room/schemas';
import { dataRoomInFlightPreload, getDataRoomSnapshot, setDataRoomSnapshot, type DataRoomSnapshot } from './data-room-cache';
import type { PageLoad } from './$types';

export const ssr = false;

function preloadDataRoom(scope: string): void {
	if (!scope || getDataRoomSnapshot(scope)) return;
	void dataRoomInFlightPreload.start(scope, async (): Promise<DataRoomSnapshot | null> => {
		try {
			const [roomAnswer, documentsAnswer, companyAnswer] = await Promise.all([
				invokeTool('dataroom_get', {}),
				invokeTool('company_document_list', {}),
				dataRoomRequest('/api/v1/data-room/company')
			]);
			const snapshot: DataRoomSnapshot = {
				room: dataRoomGetResultSchema.parse(roomAnswer),
				documents: companyDocumentListResultSchema.parse(documentsAnswer).documents,
				company: dataRoomCompanySchema.parse(companyAnswer)
			};
			if (!getDataRoomSnapshot(scope)) setDataRoomSnapshot(scope, snapshot);
			return snapshot;
		} catch {
			// Best-effort hover preload; mount-time load handles visible errors.
			return null;
		}
	});
}

export const load: PageLoad = async ({ parent }) => {
	if (!browser) return {};
	const { session, workspaceScope } = await parent();
	if (session?.authenticated && workspaceScope) {
		preloadDataRoom(workspaceScope);
	}
	return {};
};
