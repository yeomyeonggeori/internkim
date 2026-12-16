import { z } from 'zod';
import { memberAccessToken } from '$lib/public-api-call';
import { callTrackNames, type CallTrackName } from './call-tracks';

const sessionDescriptionSchema = z.object({ type: z.enum(['offer', 'answer']), sdp: z.string() });

export type SessionDescription = z.infer<typeof sessionDescriptionSchema>;

const participantSchema = z.object({
	sessionID: z.string(),
	memberID: z.string(),
	name: z.string(),
	tracks: z.array(z.enum(callTrackNames)),
	isMicrophoneOn: z.boolean(),
	isCameraOn: z.boolean()
});

export type CallParticipant = z.infer<typeof participantSchema>;

const rosterSchema = z.object({ callID: z.string(), participants: z.array(participantSchema) });

const joinedSchema = z.object({ sessionID: z.string(), iceServers: z.array(z.object({ urls: z.string() })) });

export type JoinedCall = z.infer<typeof joinedSchema>;

const tracksAnswerSchema = z.object({
	requiresImmediateRenegotiation: z.boolean().optional(),
	sessionDescription: sessionDescriptionSchema.optional(),
	tracks: z
		.array(z.object({ mid: z.string().optional(), sessionId: z.string().optional(), errorCode: z.string().optional() }))
		.optional(),
	errorCode: z.string().optional(),
	errorDescription: z.string().optional()
});

export type TracksAnswer = z.infer<typeof tracksAnswerSchema>;

export type TrackRequest =
	| { location: 'local'; mid: string; trackName: CallTrackName }
	| { location: 'remote'; sessionId: string; trackName: CallTrackName };

export type ParticipantState = { isMicrophoneOn?: boolean; isCameraOn?: boolean };

export class CallRefused extends Error {
	constructor(
		message: string,
		readonly status: number
	) {
		super(message);
		this.name = 'CallRefused';
	}
}

function refusalMessageOf(text: string, status: number): string {
	const parsed = z.object({ message: z.string() }).safeParse(JSON.parse(text || 'null'));
	return parsed.success ? parsed.data.message : `the call API answered ${status}`;
}

async function askTheCallAPI(path: string, method: string, body?: unknown): Promise<unknown> {
	const accessToken = await memberAccessToken();
	const response = await fetch(`/api/v1/calls${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${accessToken}`,
			...(body === undefined ? {} : { 'Content-Type': 'application/json' })
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	const text = await response.text();
	if (!response.ok) throw new CallRefused(refusalMessageOf(text, response.status), response.status);
	return text ? JSON.parse(text) : null;
}

function sessionPath(callID: string, sessionID: string): string {
	return `/${encodeURIComponent(callID)}/sessions/${encodeURIComponent(sessionID)}`;
}

export async function startCall(): Promise<string> {
	return z.object({ callID: z.string() }).parse(await askTheCallAPI('', 'POST')).callID;
}

export async function readCall(callID: string): Promise<CallParticipant[]> {
	return rosterSchema.parse(await askTheCallAPI(`/${encodeURIComponent(callID)}`, 'GET')).participants;
}

export async function joinCall(callID: string): Promise<JoinedCall> {
	return joinedSchema.parse(await askTheCallAPI(`/${encodeURIComponent(callID)}/sessions`, 'POST'));
}

export async function keepSession(callID: string, sessionID: string, state: ParticipantState): Promise<void> {
	await askTheCallAPI(sessionPath(callID, sessionID), 'PATCH', state);
}

export async function leaveCall(callID: string, sessionID: string): Promise<void> {
	await askTheCallAPI(sessionPath(callID, sessionID), 'DELETE');
}

export function leaveCallAsThePageCloses(callID: string, sessionID: string, accessToken: string): void {
	void fetch(`/api/v1/calls${sessionPath(callID, sessionID)}`, {
		method: 'DELETE',
		headers: { Authorization: `Bearer ${accessToken}` },
		keepalive: true
	}).catch(() => undefined);
}

export async function addTracks(
	callID: string,
	sessionID: string,
	request: { sessionDescription?: SessionDescription; tracks: TrackRequest[] }
): Promise<TracksAnswer> {
	const answer = tracksAnswerSchema.parse(await askTheCallAPI(`${sessionPath(callID, sessionID)}/tracks`, 'POST', request));
	if (answer.errorCode) throw new Error(`Cloudflare Realtime refused the tracks: ${answer.errorCode} ${answer.errorDescription ?? ''}`);
	return answer;
}

export async function renegotiate(callID: string, sessionID: string, description: SessionDescription): Promise<void> {
	await askTheCallAPI(`${sessionPath(callID, sessionID)}/renegotiate`, 'PUT', { sessionDescription: description });
}
