import type { Page, WebSocketRoute } from '@playwright/test';
import { answerThatTheMemberConsented } from '../support/member-consent';

export const memberID = '10000000-0000-4000-8000-000000000001';
export const companyID = '20000000-0000-4000-8000-000000000001';
const email = 'member@example.com';
export const readerExternalID = 'a'.repeat(64);
export const colleagueExternalID = 'c'.repeat(64);
export const readerPicture = `${companyID}/file/reader`;
export const colleaguePicture = `${companyID}/file/colleague`;
const directory = [
	{ id: memberID, name: '이샘플', email, profile_image: readerPicture, messenger: { buzz: readerExternalID }, is_admin: false },
	{ id: '10000000-0000-4000-8000-000000000002', name: '박예시', email: 'colleague@example.com', profile_image: colleaguePicture, messenger: { buzz: colleagueExternalID }, is_admin: false }
];
const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="royalblue"/></svg>';

export type Conversation = { id: string; name: string; kind: 'group'; isPrivate: boolean; participantExternalIDs: string[]; roleOfExternalID?: Record<string, string> };

export const notice: Conversation = { id: 'channel-notice', name: '공지', kind: 'group', isPrivate: false, participantExternalIDs: [readerExternalID] };
export const project: Conversation = { id: 'channel-project', name: '프로젝트', kind: 'group', isPrivate: true, participantExternalIDs: [readerExternalID] };

export type MessagesAnswer = (body: Record<string, unknown>) => object;

const noMessages: MessagesAnswer = () => ({ messages: [], hasMoreBefore: false });

export type CompanyApp = {
	conversations: Conversation[];
	sockets: WebSocketRoute[];
	listsAsked?: unknown[];
	answerMessages?: MessagesAnswer;
	searchMatches?: object[];
	agentExternalID?: () => string | undefined;
	callsHeard?: string[];
	filesAsked?: string[];
	picturesSigned?: string[][];
};

export async function signInToTheCompanyApp(
	page: Page,
	{ conversations, sockets, listsAsked = [], answerMessages = noMessages, searchMatches = [], agentExternalID = () => '', callsHeard = [], filesAsked = [], picturesSigned = [] }: CompanyApp
): Promise<void> {
	await page.addInitScript(({ memberID, email }) => {
		const issuedAt = Math.floor(Date.now() / 1000);
		const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
		localStorage.setItem('sb-127-auth-token', JSON.stringify({ access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: memberID, iat: issuedAt, exp: issuedAt + 3600 })}.fixture`, refresh_token: 'nonfunctional-fixture-refresh', token_type: 'bearer', expires_in: 3600, expires_at: issuedAt + 3600, user: { id: memberID, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } }));
	}, { memberID, email });
	await page.route('http://127.0.0.1:56801/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/auth/v1/user') return route.fulfill({ json: { id: memberID, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });
		if (url.pathname === '/storage/v1/object/sign/asset') {
			const { paths }: { paths: string[] } = route.request().postDataJSON();
			picturesSigned.push(paths);
			return route.fulfill({ json: paths.map((path) => ({ path, error: null, signedURL: `/object/sign/asset/${path}?token=sample` })) });
		}
		if (url.pathname.startsWith('/storage/v1/object/sign/asset/')) return route.fulfill({ contentType: 'image/svg+xml', body: picture });
		if (url.pathname !== '/rest/v1/member') return route.fulfill({ json: [] });
		if (url.searchParams.has('is_in_the_record') || url.searchParams.has('status')) return route.fulfill({ json: directory });
		const reader = { id: memberID, company_id: companyID, is_admin: false, name: '이샘플', messenger: { buzz: readerExternalID }, company: { slug: 'example-co', locale: 'ko' } };
		const asksForOneRow = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
		await route.fulfill({ json: asksForOneRow ? reader : [reader] });
	});
	await page.route('**/api/member/me', (route) => route.fulfill({ json: { member: { memberID } } }));
	await page.route('**/auth/session**', (route) => route.fulfill({ json: { authenticated: true, email, isAdmin: false } }));
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/agent/api/**', (route) => route.fulfill({ json: {} }));
	await page.route('**/api/v1/tools/*/invoke', async (route) => {
		const name = new URL(route.request().url()).pathname.split('/').at(-2) ?? '';
		if (name.startsWith('channel_')) return route.fulfill({ json: { tool: name, result: { pinnedChannels: [], channelOrder: [] } } });
		if (name === 'notification_settings_get') return route.fulfill({ json: { tool: name, result: { categories: [], mutedConversationIDs: [] } } });
		await route.fulfill({ json: { tool: name, result: {} } });
	});
	await answerThatTheMemberConsented(page);
	await page.routeWebSocket('**/company/*/client', (socket) => {
		sockets.push(socket);
		socket.send(JSON.stringify({ kind: 'presence', isServerConnected: true }));
		socket.onMessage((raw) => {
			const message: { kind: string; capability: string; requestID: string; body?: Record<string, unknown> } = JSON.parse(String(raw));
			if (message.kind !== 'call') return;
			callsHeard.push(message.capability);
			if (message.capability === 'person.media.prepare') filesAsked.push(String(message.body?.mediaURL));
			const answer = (body: object) => socket.send(JSON.stringify({ kind: 'result', requestID: message.requestID, status: 200, body }));
			if (message.capability === 'person.conversations.list') {
				listsAsked.push(message.body);
				return answer({ conversations });
			}
			if (message.capability === 'person.identity') return answer({ externalID: readerExternalID, name: '이샘플' });
			if (message.capability === 'person.people.list') {
				const agent = agentExternalID();
				return agent === undefined ? undefined : answer({ people: [], agentExternalID: agent });
			}
			if (message.capability === 'person.messages.list') return answer(answerMessages(message.body ?? {}));
			if (message.capability === 'person.messages.search') return answer({ matches: searchMatches });
			if (message.capability === 'person.inbox.list') return answer({ items: [] });
			if (message.capability === 'person.media.upload') return answer({ attachment: keptAttachmentOf(message.body ?? {}) });
			answer({});
		});
	});
}
function keptAttachmentOf(body: Record<string, unknown>): object {
	return { address: `https://media.example.com/${String(body.filename)}`, digest: 'kept', sizeBytes: 1, filename: body.filename, contentType: body.contentType };
}
