import { handDesktopWork, type DesktopWorkRoute } from './desktop-work';
import { DevtoolsPage } from './devtools-page';
import { openRelaySocket, type RelaySocketOpener } from './messenger-streams';

export const browserStationCapability = 'browser-station';
export const showScreenKind = 'show_screen';

export async function openRequestersScreen(
	route: DesktopWorkRoute,
	requesterEmail: string,
	openSocket: RelaySocketOpener = openRelaySocket
): Promise<DevtoolsPage> {
	if (!route.gatewayURL) throw new Error("this relay has no gateway, so it cannot reach the requester's computer");
	const screenID = crypto.randomUUID();
	const company = `${route.gatewayURL.replace(/^http/, 'ws').replace(/\/+$/, '')}/company/${encodeURIComponent(route.companyID)}`;
	const page = await DevtoolsPage.over(
		openSocket(`${company}/screen-watch/${screenID}`, { Authorization: `Bearer ${await route.hostAccessToken()}` })
	);
	const refusal = await refusalToShow(route, requesterEmail, `${company}/screen/${screenID}`);
	if (refusal === null) return page;
	page.close();
	throw new Error(`the requester's computer did not show its browser: ${refusal}`);
}

async function refusalToShow(route: DesktopWorkRoute, requesterEmail: string, screenURL: string): Promise<string | null> {
	const requestID = crypto.randomUUID();
	const answered = await handDesktopWork(
		route,
		JSON.stringify({
			requestID,
			desktopOwner: requesterEmail,
			needs: browserStationCapability,
			work: { requestID, requester: requesterEmail, kind: showScreenKind, screenURL }
		})
	);
	const { status, body, error } = recordOf(await answered.json().catch(() => null));
	const station = recordOf(body);
	if (answered.ok && status === 200 && station.page) return null;
	return [station.error, station.refusal, error].find((reason) => typeof reason === 'string' && reason !== '')?.toString() ?? `it answered ${String(status ?? answered.status)}`;
}

function recordOf(offered: unknown): Record<string, unknown> {
	if (typeof offered !== 'object' || offered === null) return {};
	return Object.fromEntries(Object.entries(offered));
}
