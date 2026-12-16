import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { Environment } from '$lib/server/agent-request';

const sfuAddress = 'https://rtc.live.cloudflare.com/v1/apps';

export type SFUApp = { appID: string; appToken: string };

export type SFUAnswer = { status: number; body: unknown };

export type SessionDescription = { type: 'offer' | 'answer'; sdp: string };

export type SFUTrack =
	| { location: 'local'; mid: string; trackName: string }
	| { location: 'remote'; sessionId: string; trackName: string };

export type SFUTracksRequest = { sessionDescription?: SessionDescription; tracks: SFUTrack[] };

const openedSessionSchema = z.object({ sessionId: z.string().min(1) });

export function sfuAppOf(environment: Environment): SFUApp {
	const appID = environment.REALTIME_SFU_APP_ID ?? '';
	const appToken = environment.REALTIME_SFU_APP_TOKEN ?? '';
	if (!appID || !appToken) error(503, 'group meetings are not configured on this server');
	return { appID, appToken };
}

async function askTheSFU(app: SFUApp, method: string, path: string, body?: unknown): Promise<SFUAnswer> {
	const response = await fetch(`${sfuAddress}/${encodeURIComponent(app.appID)}${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${app.appToken}`,
			...(body === undefined ? {} : { 'Content-Type': 'application/json' })
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	const answer = { status: response.status, body: await response.json().catch(() => null) };
	if (answer.status >= 500 || answer.status === 401 || answer.status === 403) {
		error(502, `Cloudflare Realtime answered ${answer.status} to ${method} ${path.split('/').slice(0, 2).join('/')}`);
	}
	return answer;
}

function sessionPath(sessionID: string, action: string): string {
	return `/sessions/${encodeURIComponent(sessionID)}/${action}`;
}

export async function openSFUSession(app: SFUApp): Promise<string> {
	const answer = await askTheSFU(app, 'POST', '/sessions/new');
	const opened = openedSessionSchema.safeParse(answer.body);
	if (answer.status >= 300 || !opened.success) {
		error(502, `Cloudflare Realtime answered ${answer.status} without a session when asked for one`);
	}
	return opened.data.sessionId;
}

export function addSFUTracks(app: SFUApp, sessionID: string, request: SFUTracksRequest): Promise<SFUAnswer> {
	return askTheSFU(app, 'POST', sessionPath(sessionID, 'tracks/new'), request);
}

export function renegotiateSFUSession(app: SFUApp, sessionID: string, description: SessionDescription): Promise<SFUAnswer> {
	return askTheSFU(app, 'PUT', sessionPath(sessionID, 'renegotiate'), { sessionDescription: description });
}
