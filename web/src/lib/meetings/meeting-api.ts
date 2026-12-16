import { z } from 'zod';
import { memberAccessToken } from '$lib/public-api-call';
import { meetingTrackNames, type MeetingTrackName } from './meeting-tracks';

const sessionDescriptionSchema = z.object({ type: z.enum(['offer', 'answer']), sdp: z.string() });

export type SessionDescription = z.infer<typeof sessionDescriptionSchema>;

const participantSchema = z.object({
	attendeeID: z.string(),
	memberID: z.string(),
	name: z.string(),
	tracks: z.array(z.enum(meetingTrackNames)),
	isMicrophoneOn: z.boolean(),
	isCameraOn: z.boolean()
});

export type MeetingAttendee = z.infer<typeof participantSchema>;

const rosterSchema = z.object({ meetingID: z.string(), attendees: z.array(participantSchema) });

const joinedSchema = z.object({ attendeeID: z.string(), iceServers: z.array(z.object({ urls: z.string() })) });

export type JoinedMeeting = z.infer<typeof joinedSchema>;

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
	| { location: 'local'; mid: string; trackName: MeetingTrackName }
	| { location: 'remote'; sessionId: string; trackName: MeetingTrackName };

export type AttendanceState = { isMicrophoneOn?: boolean; isCameraOn?: boolean };

export class MeetingRefused extends Error {
	constructor(
		message: string,
		readonly status: number
	) {
		super(message);
		this.name = 'MeetingRefused';
	}
}

function refusalMessageOf(text: string, status: number): string {
	const parsed = z.object({ message: z.string() }).safeParse(JSON.parse(text || 'null'));
	return parsed.success ? parsed.data.message : `the meeting API answered ${status}`;
}

async function askTheMeetingAPI(path: string, method: string, body?: unknown): Promise<unknown> {
	const accessToken = await memberAccessToken();
	const response = await fetch(`/api/v1/meetings${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${accessToken}`,
			...(body === undefined ? {} : { 'Content-Type': 'application/json' })
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	const text = await response.text();
	if (!response.ok) throw new MeetingRefused(refusalMessageOf(text, response.status), response.status);
	return text ? JSON.parse(text) : null;
}

function sessionPath(meetingID: string, attendeeID: string): string {
	return `/${encodeURIComponent(meetingID)}/attendees/${encodeURIComponent(attendeeID)}`;
}

export async function startMeeting(): Promise<string> {
	return z.object({ meetingID: z.string() }).parse(await askTheMeetingAPI('', 'POST')).meetingID;
}

export async function readMeeting(meetingID: string): Promise<MeetingAttendee[]> {
	return rosterSchema.parse(await askTheMeetingAPI(`/${encodeURIComponent(meetingID)}`, 'GET')).attendees;
}

export async function joinMeeting(meetingID: string): Promise<JoinedMeeting> {
	return joinedSchema.parse(await askTheMeetingAPI(`/${encodeURIComponent(meetingID)}/attendees`, 'POST'));
}

export async function keepAttendance(meetingID: string, attendeeID: string, state: AttendanceState): Promise<void> {
	await askTheMeetingAPI(sessionPath(meetingID, attendeeID), 'PATCH', state);
}

export async function leaveMeeting(meetingID: string, attendeeID: string): Promise<void> {
	await askTheMeetingAPI(sessionPath(meetingID, attendeeID), 'DELETE');
}

export function leaveMeetingAsThePageCloses(meetingID: string, attendeeID: string, accessToken: string): void {
	void fetch(`/api/v1/meetings${sessionPath(meetingID, attendeeID)}`, {
		method: 'DELETE',
		headers: { Authorization: `Bearer ${accessToken}` },
		keepalive: true
	}).catch(() => undefined);
}

export async function addTracks(
	meetingID: string,
	attendeeID: string,
	request: { sessionDescription?: SessionDescription; tracks: TrackRequest[] }
): Promise<TracksAnswer> {
	const answer = tracksAnswerSchema.parse(await askTheMeetingAPI(`${sessionPath(meetingID, attendeeID)}/tracks`, 'POST', request));
	if (answer.errorCode) throw new Error(`Cloudflare Realtime refused the tracks: ${answer.errorCode} ${answer.errorDescription ?? ''}`);
	return answer;
}

export async function renegotiate(meetingID: string, attendeeID: string, description: SessionDescription): Promise<void> {
	await askTheMeetingAPI(`${sessionPath(meetingID, attendeeID)}/renegotiate`, 'PUT', { sessionDescription: description });
}
