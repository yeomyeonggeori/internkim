import { WorkerEntrypoint } from 'cloudflare:workers';
import {
	JSONWebKeyCache,
	TokenRefused,
	companyOfMessengerAddress,
	resolveMember,
	verifyToken,
	whetherTheHostHoldsTheCompany,
	type CallerIdentity,
	type TokenClaims
} from './identity';
import type { OneShotAnswer, OneShotCall } from './routing';
import {
	digestOf,
	digestsMatch,
	desktopOwnerHeader,
	jsonResponse,
	memberHeader,
	screenHeader,
	screenSideHeader,
	streamAddressHeader,
	streamHostHeader,
	streamPathHeader,
	workerBoxHeader
} from './company-connection';
import { answerMessengerRequest, isPageNavigation } from './messenger';
import { MessengerAddresses } from './messenger-address';
import type { ScreenSide } from './socket-attachment';
import { meetingAppOf, meetingMemberHeader, meetingTokenHeader } from './meeting-room';

export type WorkerEnvironment = {
	COMPANY_CONNECTIONS: DurableObjectNamespace;
	MEETING_ROOMS: DurableObjectNamespace;
	INTERNKIM_APP_URL?: string;
	GEMINI_API_KEY?: string;
	SUPABASE_URL: string;
	SUPABASE_PUBLISHABLE_KEY: string;
	SUPABASE_JWKS_URL?: string;
	GATEWAY_ADMIN_TOKEN?: string;
	DO_LOCATION_HINT?: DurableObjectLocationHint;
};

export default {
	fetch(request: Request, environment: WorkerEnvironment): Promise<Response> {
		return route(request, environment);
	}
} satisfies ExportedHandler<WorkerEnvironment>;

async function route(request: Request, environment: WorkerEnvironment): Promise<Response> {
	const url = new URL(request.url);
	const path = url.pathname.split('/').filter(Boolean);
	if (path[0] === meetingPathSegment && path.length === 3 && path[2] === 'room') return enterMeetingRoom(request, environment, decodeURIComponent(path[1]));
	if (path[0] !== companyPathSegment) return reachTheMessenger(request, environment, url);
	const companyID = decodeURIComponent(path[1] ?? '');
	if (path.length === 4 && path[2] === 'screen') return showScreen(environment, companyID, path[3]);
	if (path.length === 4 && path[2] === 'screen-watch') return watchScreen(request, environment, companyID, path[3]);
	if (path.length !== 3) return jsonResponse({ error: 'not found' }, 404);

	if (path[2] === 'client') return joinAsClient(request, environment, companyID);
	if (path[2] === 'host') return joinAsHost(request, environment, companyID);
	if (path[2] === 'server') return joinAsServer(request, environment, companyID);
	if (path[2] === 'server-key') return storeServerKey(request, environment, companyID);
	if (path[2] === 'call') return takeCompanyCall(request, environment, companyID);
	if (path[2] === 'record-changed') return announceRecordChanged(request, environment, companyID);
	if (path[2] === 'worker') return joinAsWorker(request, environment, companyID);
	if (path[2] === 'desktop') return joinAsDesktop(request, environment, companyID);
	if (path[2] === 'work') return postWork(request, environment, companyID);
	if (path[2] === 'desktop-work') return postDesktopWork(request, environment, companyID);
	return jsonResponse({ error: 'not found' }, 404);
}

const companyPathSegment = 'company';
const meetingPathSegment = 'meeting';

async function enterMeetingRoom(request: Request, environment: WorkerEnvironment, meetingID: string): Promise<Response> {
	if (request.headers.get('Upgrade') !== 'websocket') return jsonResponse({ error: 'a meeting room speaks websocket' }, 426);
	const app = meetingAppOf(environment);
	if (app === null) return jsonResponse({ error: 'this gateway knows no web app, so it holds no meeting rooms' }, 503);
	const token = tokenOfferedByBrowser(request);
	if (!token) return jsonResponse({ error: 'this call carried no token' }, 401);
	const member = await signedInMemberOf(token, environment);
	if (member instanceof Response) return member;
	const admitted = await app.admits(token, meetingID);
	if (admitted !== 200) return jsonResponse({ error: 'this member may not enter that meeting' }, admitted === 404 ? 404 : 403);
	const rooms = environment.MEETING_ROOMS;
	return rooms.get(rooms.idFromName(meetingID), { locationHint: locationHintOf(environment) }).fetch(
		new Request(`https://connection-gateway/meeting/${encodeURIComponent(meetingID)}/room`, {
			headers: {
				Upgrade: 'websocket',
				'Sec-WebSocket-Protocol': request.headers.get('Sec-WebSocket-Protocol') ?? '',
				[meetingMemberHeader]: member.memberID,
				[meetingTokenHeader]: token
			}
		})
	);
}

async function signedInMemberOf(token: string, environment: WorkerEnvironment): Promise<CallerIdentity | Response> {
	try {
		const claims = await verifyToken(token, keyCacheFor(environment), issuerOf(environment), Math.floor(Date.now() / 1000));
		return await resolveMember(environment.SUPABASE_URL, environment.SUPABASE_PUBLISHABLE_KEY, token, claims.sub);
	} catch (refusal) {
		if (refusal instanceof TokenRefused) return jsonResponse({ error: refusal.message }, 401);
		throw refusal;
	}
}

async function reachTheMessenger(request: Request, environment: WorkerEnvironment, url: URL): Promise<Response> {
	const slug = messengerSlugOf(url.hostname);
	if (!slug) return jsonResponse({ error: 'not found' }, 404);
	if (isPageNavigation(request, url.pathname)) return Response.redirect(theZoneAddressOf(url), 308);
	const companyID = await messengerAddressesFor(environment).companyOf(slug);
	if (!companyID) return jsonResponse({ error: 'no company messenger answers at this address' }, 404);
	if (request.headers.get('Upgrade') === 'websocket') return openMessengerStream(request, environment, companyID, url);
	return answerMessengerRequest(request, url.host, (capability, body) => callTheMessenger(environment, companyID, capability, body));
}

function theZoneAddressOf(url: URL): string {
	const zone = url.hostname.split('.').slice(1).join('.');
	return `https://${zone}${url.pathname}${url.search}`;
}

function messengerSlugOf(hostname: string): string | null {
	const labels = hostname.toLowerCase().split('.');
	if (labels.length < 3) return null;
	return labels[0] || null;
}

let sharedMessengerAddresses: MessengerAddresses | undefined;

function messengerAddressesFor(environment: WorkerEnvironment): MessengerAddresses {
	sharedMessengerAddresses ??= new MessengerAddresses((slug) =>
		companyOfMessengerAddress(environment.SUPABASE_URL, environment.SUPABASE_PUBLISHABLE_KEY, slug)
	);
	return sharedMessengerAddresses;
}

function openMessengerStream(
	request: Request,
	environment: WorkerEnvironment,
	companyID: string,
	url: URL
): Promise<Response> {
	const headers: Record<string, string> = {
		...headersOf(request),
		[streamHostHeader]: url.host,
		[streamPathHeader]: `${url.pathname}${url.search}`
	};
	const address = request.headers.get('CF-Connecting-IP');
	if (address) headers[streamAddressHeader] = address;
	return connectionFor(environment, companyID).fetch(
		new Request(`https://connection-gateway/company/${encodeURIComponent(companyID)}/stream-session`, { headers })
	);
}

async function callTheMessenger(
	environment: WorkerEnvironment,
	companyID: string,
	capability: string,
	body: Record<string, unknown>
): Promise<OneShotAnswer> {
	const answered = await askTheCompany(environment, companyID, 'messenger-call', { requestID: crypto.randomUUID(), capability, body });
	return oneShotAnswerOfResponse(await answered.json());
}

function askTheCompany(environment: WorkerEnvironment, companyID: string, endpoint: string, body: unknown): Promise<Response> {
	return connectionFor(environment, companyID).fetch(
		new Request(`https://connection-gateway/company/${encodeURIComponent(companyID)}/${endpoint}`, {
			method: 'POST',
			body: JSON.stringify(body)
		})
	);
}

function oneShotAnswerOfResponse(document: unknown): OneShotAnswer {
	if (typeof document !== 'object' || document === null) return { requestID: '', status: 502, body: null };
	const record: Record<string, unknown> = { ...document };
	return {
		requestID: typeof record.requestID === 'string' ? record.requestID : '',
		status: typeof record.status === 'number' ? record.status : 502,
		body: record.body
	};
}

async function joinAsClient(
	request: Request,
	environment: WorkerEnvironment,
	companyID: string
): Promise<Response> {
	const member = await verifiedMemberOf(request, environment, companyID);
	if (member instanceof Response) return member;
	return connectionFor(environment, companyID).fetch(
		new Request(request.url, { headers: { ...headersOf(request), [memberHeader]: member.memberID } })
	);
}

async function joinAsDesktop(
	request: Request,
	environment: WorkerEnvironment,
	companyID: string
): Promise<Response> {
	const member = await verifiedMemberOf(request, environment, companyID);
	if (member instanceof Response) return member;
	if (!member.email) return jsonResponse({ error: 'this account has no address a desktop could answer for' }, 403);
	return connectionFor(environment, companyID).fetch(
		new Request(`https://connection-gateway/company/${encodeURIComponent(companyID)}/desktop-session${new URL(request.url).search}`, {
			method: request.method,
			headers: { ...headersOf(request), [desktopOwnerHeader]: member.email }
		})
	);
}

async function verifiedMemberOf(
	request: Request,
	environment: WorkerEnvironment,
	companyID: string
): Promise<CallerIdentity | Response> {
	const token = bearerOf(request) ?? tokenOfferedByBrowser(request);
	if (!token) return jsonResponse({ error: 'this call carried no token' }, 401);
	try {
		const claims = await verifyToken(token, keyCacheFor(environment), issuerOf(environment), Math.floor(Date.now() / 1000));
		const identity = await resolveMember(environment.SUPABASE_URL, environment.SUPABASE_PUBLISHABLE_KEY, token, claims.sub);
		if (identity.companyID !== companyID) return jsonResponse({ error: 'this account belongs to another company' }, 403);
		return identity;
	} catch (refusal) {
		if (refusal instanceof TokenRefused) return jsonResponse({ error: refusal.message }, 401);
		throw refusal;
	}
}

function joinAsServer(
	request: Request,
	environment: WorkerEnvironment,
	companyID: string
): Promise<Response> {
	return connectionFor(environment, companyID).fetch(request);
}

async function joinAsHost(
	request: Request,
	environment: WorkerEnvironment,
	companyID: string
): Promise<Response> {
	const host = await verifiedServingHostOf(request, environment, companyID);
	if (host instanceof Response) return host;
	return connectionFor(environment, companyID).fetch(
		new Request(`https://connection-gateway/company/${encodeURIComponent(companyID)}/host-session${new URL(request.url).search}`, {
			method: request.method,
			headers: headersOf(request)
		})
	);
}

async function verifiedServingHostOf(
	request: Request,
	environment: WorkerEnvironment,
	companyID: string
): Promise<TokenClaims | Response> {
	const token = bearerOf(request);
	if (!token) return jsonResponse({ error: 'this call carried no token' }, 401);
	try {
		const claims = await verifyToken(
			token,
			keyCacheFor(environment),
			issuerOf(environment),
			Math.floor(Date.now() / 1000)
		);
		if (claims.hostCompanyID !== companyID) {
			return jsonResponse({ error: 'this token is not the company host' }, 403);
		}
		const holdsTheCompany = await whetherTheHostHoldsTheCompany(environment.SUPABASE_URL, environment.SUPABASE_PUBLISHABLE_KEY, token);
		if (holdsTheCompany === null) return jsonResponse({ error: 'this computer is no longer the company host' }, 403);
		if (!holdsTheCompany) return jsonResponse({ error: 'another box holds the company, so this computer does not serve it' }, 409);
		return claims;
	} catch (refusal) {
		if (refusal instanceof TokenRefused) return jsonResponse({ error: refusal.message }, 401);
		throw refusal;
	}
}

async function watchScreen(request: Request, environment: WorkerEnvironment, companyID: string, screenID: string): Promise<Response> {
	const host = await verifiedServingHostOf(request, environment, companyID);
	if (host instanceof Response) return host;
	return joinScreen(environment, companyID, screenID, 'watcher');
}

// The screen's identifier is the desktop's proof: the host drew it at random and told only that desktop.
function showScreen(environment: WorkerEnvironment, companyID: string, screenID: string): Promise<Response> {
	return joinScreen(environment, companyID, screenID, 'shown');
}

function joinScreen(environment: WorkerEnvironment, companyID: string, screenID: string, side: ScreenSide): Promise<Response> {
	return connectionFor(environment, companyID).fetch(
		new Request(`https://connection-gateway/company/${encodeURIComponent(companyID)}/screen-session`, {
			headers: { Upgrade: 'websocket', [screenHeader]: screenID, [screenSideHeader]: side }
		})
	);
}

type VerifiedBox = { boxKey: string; holdsTheCompany: boolean };

async function verifiedBoxOf(request: Request, environment: WorkerEnvironment, companyID: string): Promise<VerifiedBox | Response> {
	const token = bearerOf(request);
	if (!token) return jsonResponse({ error: 'this call carried no token' }, 401);
	try {
		const claims = await verifyToken(token, keyCacheFor(environment), issuerOf(environment), Math.floor(Date.now() / 1000));
		if (claims.hostCompanyID !== companyID || !claims.hostBoxKey) {
			return jsonResponse({ error: 'this token is not one of the company\'s boxes' }, 403);
		}
		const holdsTheCompany = await whetherTheHostHoldsTheCompany(environment.SUPABASE_URL, environment.SUPABASE_PUBLISHABLE_KEY, token);
		if (holdsTheCompany === null) return jsonResponse({ error: 'this computer is no longer one of the company\'s boxes' }, 403);
		return { boxKey: claims.hostBoxKey, holdsTheCompany };
	} catch (refusal) {
		if (refusal instanceof TokenRefused) return jsonResponse({ error: refusal.message }, 401);
		throw refusal;
	}
}

async function joinAsWorker(request: Request, environment: WorkerEnvironment, companyID: string): Promise<Response> {
	const verified = await verifiedBoxOf(request, environment, companyID);
	if (verified instanceof Response) return verified;
	return connectionFor(environment, companyID).fetch(
		new Request(`https://connection-gateway/company/${encodeURIComponent(companyID)}/worker-session`, {
			method: request.method,
			headers: { ...headersOf(request), [workerBoxHeader]: verified.boxKey }
		})
	);
}

async function postWork(request: Request, environment: WorkerEnvironment, companyID: string): Promise<Response> {
	const verified = await verifiedBoxOf(request, environment, companyID);
	if (verified instanceof Response) return verified;
	if (!verified.holdsTheCompany) return jsonResponse({ error: 'only the box that holds the company puts work in its queue' }, 409);
	return connectionFor(environment, companyID).fetch(
		new Request(`https://connection-gateway/company/${encodeURIComponent(companyID)}/work`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: await request.text()
		})
	);
}

async function postDesktopWork(request: Request, environment: WorkerEnvironment, companyID: string): Promise<Response> {
	const host = await verifiedServingHostOf(request, environment, companyID);
	if (host instanceof Response) return host;
	return connectionFor(environment, companyID).fetch(
		new Request(`https://connection-gateway/company/${encodeURIComponent(companyID)}/desktop-work`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: await request.text()
		})
	);
}

async function holdsTheGatewayToken(request: Request, environment: WorkerEnvironment): Promise<boolean> {
	const expected = environment.GATEWAY_ADMIN_TOKEN;
	if (!expected) return false;
	return digestsMatch(await digestOf(bearerOf(request) ?? ''), await digestOf(expected));
}

async function takeCompanyCall(
	request: Request,
	environment: WorkerEnvironment,
	companyID: string
): Promise<Response> {
	if (!(await holdsTheGatewayToken(request, environment))) {
		return jsonResponse({ error: 'this call may not speak to a company' }, 401);
	}
	return connectionFor(environment, companyID).fetch(request);
}

async function announceRecordChanged(request: Request, environment: WorkerEnvironment, companyID: string): Promise<Response> {
	if (request.method !== 'POST') return jsonResponse({ error: 'a change is announced with POST' }, 405);
	if (!(await holdsTheGatewayToken(request, environment))) {
		return jsonResponse({ error: 'this call may not speak to a company' }, 401);
	}
	return recordChangedAt(environment, companyID, await request.text());
}

function recordChangedAt(environment: WorkerEnvironment, companyID: string, body: string): Promise<Response> {
	return connectionFor(environment, companyID).fetch(
		new Request(`https://connection-gateway/company/${encodeURIComponent(companyID)}/record-changed`, { method: 'POST', body })
	);
}

async function storeServerKey(
	request: Request,
	environment: WorkerEnvironment,
	companyID: string
): Promise<Response> {
	if (!(await holdsTheGatewayToken(request, environment))) {
		return jsonResponse({ error: 'this call may not set a server key' }, 401);
	}
	return connectionFor(environment, companyID).fetch(request);
}

function issuerOf(environment: WorkerEnvironment): string {
	return `${environment.SUPABASE_URL.replace(/\/+$/, '')}/auth/v1`;
}

let sharedKeyCache: JSONWebKeyCache | undefined;

function keyCacheFor(environment: WorkerEnvironment): JSONWebKeyCache {
	sharedKeyCache ??= new JSONWebKeyCache(
		environment.SUPABASE_JWKS_URL ?? `${issuerOf(environment)}/.well-known/jwks.json`
	);
	return sharedKeyCache;
}

const defaultLocationHint: DurableObjectLocationHint = 'apac';
const validLocationHints = new Set<DurableObjectLocationHint>([
	'wnam',
	'enam',
	'sam',
	'weur',
	'eeur',
	'apac',
	'oc',
	'afr',
	'me'
]);

function locationHintOf(environment: WorkerEnvironment): DurableObjectLocationHint {
	const configured = environment.DO_LOCATION_HINT?.trim();
	if (configured && validLocationHints.has(configured as DurableObjectLocationHint)) {
		return configured as DurableObjectLocationHint;
	}
	return defaultLocationHint;
}

function connectionFor(environment: WorkerEnvironment, companyID: string): DurableObjectStub {
	const namespace = environment.COMPANY_CONNECTIONS;
	return namespace.get(namespace.idFromName(companyID), { locationHint: locationHintOf(environment) });
}

function bearerOf(request: Request): string | null {
	const offered = request.headers.get('Authorization') ?? '';
	return offered.startsWith('Bearer ') ? offered.slice('Bearer '.length).trim() || null : null;
}

const browserTokenProtocol = 'internkim.bearer.';

// A browser cannot put a header on a websocket handshake, so it carries the
// token as a subprotocol instead. The chosen protocol has to be echoed back or
// the browser closes the connection it just opened.
function tokenOfferedByBrowser(request: Request): string | null {
	const offered = request.headers.get('Sec-WebSocket-Protocol') ?? '';
	for (const protocol of offered.split(',')) {
		const trimmed = protocol.trim();
		if (trimmed.startsWith(browserTokenProtocol)) return trimmed.slice(browserTokenProtocol.length) || null;
	}
	return null;
}

function headersOf(request: Request): Record<string, string> {
	const headers: Record<string, string> = {};
	request.headers.forEach((value, name) => {
		headers[name] = value;
	});
	return headers;
}

// A Cloudflare WorkerEntrypoint is reachable only through a service binding.
export class CompanyCalls extends WorkerEntrypoint<WorkerEnvironment> {
	async announceRecordChanged(companyID: string, subjects: string[]): Promise<void> {
		const answered = await recordChangedAt(this.env, companyID, JSON.stringify({ subjects }));
		if (!answered.ok) throw new Error(`the company connection answered ${answered.status} to what changed`);
	}

	async callCompany(companyID: string, call: OneShotCall): Promise<OneShotAnswer> {
		const answered = await connectionFor(this.env, companyID).fetch(
			new Request(`https://connection-gateway/company/${encodeURIComponent(companyID)}/call`, {
				method: 'POST',
				body: JSON.stringify(call)
			})
		);
		if (answered.status === 400) {
			throw new TypeError('a company call names a requestID and a capability');
		}
		if (!answered.ok) {
			const text = await answered.text().catch(() => '');
			let body: unknown = null;
			if (text.trim()) {
				try {
					body = JSON.parse(text);
				} catch {
					body = { error: text.trim() };
				}
			}
			return { requestID: call.requestID ?? '', status: answered.status, body };
		}
		return (await answered.json()) as OneShotAnswer;
	}
}

export { CompanyConnectionObject } from './company-connection';
export { MeetingRoomObject } from './meeting-room';
