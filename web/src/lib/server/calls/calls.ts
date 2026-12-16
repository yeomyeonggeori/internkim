import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { CallingMember } from '$lib/server/member-request';
import {
	addSFUTracks,
	openSFUSession,
	renegotiateSFUSession,
	type SessionDescription,
	type SFUAnswer,
	type SFUApp
} from './realtime-sfu';
import { callTrackNames, type CallTrackName } from '$lib/calls/call-tracks';

export type CallParticipant = {
	sessionID: string;
	memberID: string;
	name: string;
	tracks: CallTrackName[];
	isMicrophoneOn: boolean;
	isCameraOn: boolean;
};

export type CallRoster = { callID: string; participants: CallParticipant[] };

export type JoinedCall = { sessionID: string; iceServers: { urls: string }[] };

export type ParticipantState = { isMicrophoneOn?: boolean; isCameraOn?: boolean };

type Caller = Pick<CallingMember, 'record' | 'companyID' | 'memberID'>;

const presenceWindowMilliseconds = 45_000;
const stunServer = { urls: 'stun:stun.cloudflare.com:3478' };

const sessionDescriptionSchema = z.object({ type: z.enum(['offer', 'answer']), sdp: z.string().min(1).max(200_000) }).strict();

const trackSchema = z.discriminatedUnion('location', [
	z.object({ location: z.literal('local'), mid: z.string().min(1).max(16), trackName: z.enum(callTrackNames) }).strict(),
	z.object({ location: z.literal('remote'), sessionId: z.string().min(1).max(128), trackName: z.enum(callTrackNames) }).strict()
]);

export const tracksRequestSchema = z
	.object({ sessionDescription: sessionDescriptionSchema.optional(), tracks: z.array(trackSchema).min(1).max(64) })
	.strict();

export type CallTracksRequest = z.infer<typeof tracksRequestSchema>;

export const renegotiationSchema = z.object({ sessionDescription: sessionDescriptionSchema }).strict();

export const participantStateSchema = z
	.object({ isMicrophoneOn: z.boolean().optional(), isCameraOn: z.boolean().optional() })
	.strict();

const sessionRowSchema = z.object({
	id: z.string(),
	member_id: z.string(),
	published_tracks: z.array(z.enum(callTrackNames)),
	is_microphone_on: z.boolean(),
	is_camera_on: z.boolean(),
	member: z.object({ name: z.string().nullable() }).nullable()
});

const answeredTracksSchema = z.object({
	tracks: z.array(z.object({ trackName: z.string().optional(), errorCode: z.string().optional() })).optional()
});

function presentSince(): string {
	return new Date(Date.now() - presenceWindowMilliseconds).toISOString();
}

async function refuseUnlessTheCompanyPays(member: Caller): Promise<void> {
	const { data, error: failure } = await member.record.rpc('company_subscription_pays', { target_company: member.companyID });
	if (failure) error(500, failure.message);
	if (data !== true) error(402, 'group calls come with a subscription, and this company has none that pays');
}

export async function startCall(member: Caller): Promise<string> {
	await refuseUnlessTheCompanyPays(member);
	const { data, error: failure } = await member.record
		.from('call')
		.insert({ company_id: member.companyID, started_by: member.memberID })
		.select('id')
		.single();
	if (failure) error(500, failure.message);
	return z.object({ id: z.string() }).parse(data).id;
}

async function refuseUnlessTheCallIsTheCompanys(member: Caller, callID: string): Promise<void> {
	if (!z.string().uuid().safeParse(callID).success) error(404, 'no call has that id');
	const { data, error: failure } = await member.record
		.from('call')
		.select('id')
		.eq('id', callID)
		.eq('company_id', member.companyID)
		.maybeSingle();
	if (failure) error(500, failure.message);
	if (!data) error(404, 'no call of this company has that id');
}

async function presentSessions(member: Caller, callID: string) {
	const { data, error: failure } = await member.record
		.from('call_session')
		.select('id, member_id, published_tracks, is_microphone_on, is_camera_on, member:member_id(name)')
		.eq('call_id', callID)
		.is('left_at', null)
		.gte('seen_at', presentSince());
	if (failure) error(500, failure.message);
	return z.array(sessionRowSchema).parse(data);
}

export async function readCall(member: Caller, callID: string): Promise<CallRoster> {
	await refuseUnlessTheCallIsTheCompanys(member, callID);
	const sessions = await presentSessions(member, callID);
	return {
		callID,
		participants: sessions.map((session) => ({
			sessionID: session.id,
			memberID: session.member_id,
			name: session.member?.name ?? '',
			tracks: session.published_tracks,
			isMicrophoneOn: session.is_microphone_on,
			isCameraOn: session.is_camera_on
		}))
	};
}

export async function joinCall(member: Caller, callID: string, app: SFUApp): Promise<JoinedCall> {
	await refuseUnlessTheCompanyPays(member);
	await refuseUnlessTheCallIsTheCompanys(member, callID);
	const sessionID = await openSFUSession(app);
	const { error: failure } = await member.record
		.from('call_session')
		.insert({ id: sessionID, call_id: callID, member_id: member.memberID });
	if (failure) error(500, failure.message);
	return { sessionID, iceServers: [stunServer] };
}

async function ownPresentSession(member: Caller, callID: string, sessionID: string) {
	const { data, error: failure } = await member.record
		.from('call_session')
		.select('published_tracks')
		.eq('id', sessionID)
		.eq('call_id', callID)
		.eq('member_id', member.memberID)
		.is('left_at', null)
		.maybeSingle();
	if (failure) error(500, failure.message);
	if (!data) error(404, 'this member holds no session of that call');
	return z.object({ published_tracks: z.array(z.enum(callTrackNames)) }).parse(data);
}

export async function keepPresent(member: Caller, callID: string, sessionID: string, state: ParticipantState): Promise<void> {
	const { data, error: failure } = await member.record
		.from('call_session')
		.update({
			seen_at: new Date().toISOString(),
			...(state.isMicrophoneOn === undefined ? {} : { is_microphone_on: state.isMicrophoneOn }),
			...(state.isCameraOn === undefined ? {} : { is_camera_on: state.isCameraOn })
		})
		.eq('id', sessionID)
		.eq('call_id', callID)
		.eq('member_id', member.memberID)
		.is('left_at', null)
		.select('id');
	if (failure) error(500, failure.message);
	if (!data?.length) error(404, 'this member holds no session of that call');
}

export async function leaveCall(member: Caller, callID: string, sessionID: string): Promise<void> {
	const { error: failure } = await member.record
		.from('call_session')
		.update({ left_at: new Date().toISOString() })
		.eq('id', sessionID)
		.eq('call_id', callID)
		.eq('member_id', member.memberID)
		.is('left_at', null);
	if (failure) error(500, failure.message);
}

async function refuseUnlessEveryRemoteSessionIsPresent(
	member: Caller,
	callID: string,
	ownSessionID: string,
	request: CallTracksRequest
): Promise<void> {
	const remoteSessionIDs = request.tracks.flatMap((track) => (track.location === 'remote' ? [track.sessionId] : []));
	if (remoteSessionIDs.length === 0) return;
	const present = new Set((await presentSessions(member, callID)).map((session) => session.id));
	const absent = remoteSessionIDs.filter((sessionID) => sessionID === ownSessionID || !present.has(sessionID));
	if (absent.length > 0) error(403, 'a track can be received only from another session present in the same call');
}

function tracksPublishedBy(request: CallTracksRequest, answer: SFUAnswer): CallTrackName[] {
	const answered = answeredTracksSchema.safeParse(answer.body);
	const failedNames = new Set(
		(answered.success ? (answered.data.tracks ?? []) : []).filter((track) => track.errorCode).map((track) => track.trackName)
	);
	return request.tracks.flatMap((track) =>
		track.location === 'local' && !failedNames.has(track.trackName) ? [track.trackName] : []
	);
}

async function recordPublishedTracks(member: Caller, sessionID: string, before: CallTrackName[], added: CallTrackName[]): Promise<void> {
	const published = callTrackNames.filter((name) => before.includes(name) || added.includes(name));
	if (published.length === before.length) return;
	const { error: failure } = await member.record.from('call_session').update({ published_tracks: published }).eq('id', sessionID);
	if (failure) error(500, failure.message);
}

export async function addTracks(
	member: Caller,
	callID: string,
	sessionID: string,
	request: CallTracksRequest,
	app: SFUApp
): Promise<SFUAnswer> {
	const session = await ownPresentSession(member, callID, sessionID);
	await refuseUnlessEveryRemoteSessionIsPresent(member, callID, sessionID, request);
	const answer = await addSFUTracks(app, sessionID, request);
	if (answer.status < 300) await recordPublishedTracks(member, sessionID, session.published_tracks, tracksPublishedBy(request, answer));
	return answer;
}

export async function renegotiate(
	member: Caller,
	callID: string,
	sessionID: string,
	description: SessionDescription,
	app: SFUApp
): Promise<SFUAnswer> {
	await ownPresentSession(member, callID, sessionID);
	return renegotiateSFUSession(app, sessionID, description);
}
