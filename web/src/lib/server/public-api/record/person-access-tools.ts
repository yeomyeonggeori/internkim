import { connectedAppsOf, disconnectApp, type AppHolder, type ConnectedApp } from '$lib/server/connected-apps';
import { personalAccessTokens, planeCredentialsOf, type PersonalAccessToken } from '$lib/server/control-plane';
import type {
	PersonConnectedAppDeleteInput,
	PersonConnectedAppDeleteResult,
	PersonConnectedAppListInput,
	PersonConnectedAppListResult,
	PersonTokenDeleteInput,
	PersonTokenDeleteResult,
	PersonTokenListInput,
	PersonTokenListResult
} from '../catalog/person-access';
import { AccessRefused, InputRefused, type Refusal, ServiceUnanswered, TargetMissing } from '../refusal';
import { revokedUnlessRefused, type TokenRefusal } from '../tokens';
import type { RecordContext, ToolBearer, ToolPlace } from './company';
import { titleNearness } from './hint-nearness';
import { HintRefused, normalized, resolveHint, titleReachOf, type HintMatcher } from './hint-resolution';
import { ascendingPositions, pageOf } from './list-page';

const tokensByName = {
	positionOf: (token: PersonalAccessToken) => [token.name],
	compare: ascendingPositions
};

const appsByName = {
	positionOf: (app: ConnectedApp) => [app.name, app.clientID],
	compare: ascendingPositions
};

const appMatcher: HintMatcher<ConnectedApp> = {
	identifiersOf: (app) => [app.clientID],
	reachOf: titleReachOf((app) => app.name),
	nearnessTo: (app, hint) => titleNearness(normalized(hint), normalized(app.name))
};

export async function personTokenList(
	context: RecordContext,
	input: PersonTokenListInput,
	bearer: ToolBearer
): Promise<PersonTokenListResult> {
	const held = await personalAccessTokens(context.accountDirectory, context.requesterID);
	const { items, totalCount, nextCursor } = pageOf('person_token_list', held, tokensByName, input);
	return {
		tokens: items.map(({ name, ...token }) => ({ tokenName: name, ...token, isMakingThisCall: name === bearer.tokenName })),
		totalCount,
		...(nextCursor ? { nextCursor } : {})
	};
}

export async function personTokenDelete(
	context: RecordContext,
	input: PersonTokenDeleteInput,
	bearer: ToolBearer
): Promise<PersonTokenDeleteResult> {
	const refused = await revokedUnlessRefused(context.accountDirectory, context.requesterID, bearer, input.tokenName);
	if (refused) throw refusalOfToken(refused);
	return { tokenName: input.tokenName };
}

function refusalOfToken({ status, message }: TokenRefusal): Refusal {
	if (status === 403) return new AccessRefused(message);
	if (status === 404) return new TargetMissing(message, 'person_token_not_found');
	return new InputRefused(message);
}

export async function personConnectedAppList(
	context: RecordContext,
	input: PersonConnectedAppListInput,
	bearer: ToolBearer,
	place: ToolPlace
): Promise<PersonConnectedAppListResult> {
	const apps = await connectedAppsOf(appHolderOf(context, bearer, place));
	const { items, totalCount, nextCursor } = pageOf('person_connected_app_list', apps, appsByName, input);
	return { apps: items, totalCount, ...(nextCursor ? { nextCursor } : {}) };
}

export async function personConnectedAppDelete(
	context: RecordContext,
	input: PersonConnectedAppDeleteInput,
	bearer: ToolBearer,
	place: ToolPlace
): Promise<PersonConnectedAppDeleteResult> {
	const holder = appHolderOf(context, bearer, place);
	const { clientID, name } = appOfHint(await connectedAppsOf(holder), input.appHint);
	await disconnectApp(holder, clientID);
	return { clientID, name };
}

function appOfHint(apps: ConnectedApp[], hint: string): ConnectedApp {
	const resolution = resolveHint(hint, apps, appMatcher);
	if (resolution.outcome === 'resolved') return resolution.match;
	const candidates = resolution.candidates.map((app) => ({ id: app.clientID, label: `${app.name}, allowed ${app.grantedAt}` }));
	throw new HintRefused('connectedApp', hint, resolution.outcome, candidates);
}

function appHolderOf(context: RecordContext, bearer: ToolBearer, place: ToolPlace): AppHolder {
	const plane = planeCredentialsOf(place.environment);
	if (!plane) throw new ServiceUnanswered('the sign-in server is not configured');
	return { plane, accessToken: bearer.accessToken, record: context.accountDirectory, memberID: context.requesterID };
}
