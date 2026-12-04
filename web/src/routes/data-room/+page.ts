import { browser } from '$app/environment';
import { invokeTool } from '$lib/public-api-call';
import { dataRoomCompanySchema } from '$lib/data-room/company';
import { dataRoomRequest } from '$lib/data-room/guest';
import { companyDocumentListResultSchema, dataRoomGetResultSchema } from '$lib/data-room/schemas';
import { getDataRoomSnapshot, setDataRoomSnapshot } from './data-room-cache';
import type { PageLoad } from './$types';

export const ssr = false;

const inFlightPreloads = new Map<string, Promise<void>>();

function preloadDataRoom(scope: string): void {
	if (!scope || getDataRoomSnapshot(scope) || inFlightPreloads.has(scope)) return;
	const request = (async () => {
		try {
			const [roomAnswer, documentsAnswer, companyAnswer] = await Promise.all([
				invokeTool('dataroom_get', {}),
				invokeTool('company_document_list', {}),
				dataRoomRequest('/api/v1/data-room/company')
			]);
			if (getDataRoomSnapshot(scope)) return;
			setDataRoomSnapshot(scope, {
				room: dataRoomGetResultSchema.parse(roomAnswer),
				documents: companyDocumentListResultSchema.parse(documentsAnswer).documents,
				company: dataRoomCompanySchema.parse(companyAnswer)
			});
		} catch {
			// Best-effort hover preload; mount-time load handles visible errors.
		}
	})();
	inFlightPreloads.set(scope, request);
	void request.finally(() => {
		if (inFlightPreloads.get(scope) === request) inFlightPreloads.delete(scope);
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
