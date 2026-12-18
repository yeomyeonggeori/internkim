import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { CallingMember } from '$lib/server/member-request';
import { announceRecordChanged, type CompanyCallEnvironment } from '$lib/server/public-api/company-call';
import {
	addSFUTracks,
	openSFUSession,
	renegotiateSFUSession,
	type SessionDescription,
	type SFUAnswer,
	type SFUApp
} from './realtime-sfu';
import { meetingTrackNames, type MeetingTrackName } from '$lib/meetings/meeting-tracks';

export type MeetingAttendee = {
	attendeeID: string;
	memberID: string;
	name: string;
	tracks: MeetingTrackName[];
	isMicrophoneOn: boolean;
	isCameraOn: boolean;
};

export type MeetingRoster = { meetingID: string; attendees: MeetingAttendee[] };

export type JoinedMeeting = { attendeeID: string; iceServers: { urls: string }[] };

export type AttendanceState = { isMicrophoneOn?: boolean; isCameraOn?: boolean };

type Caller = Pick<CallingMember, 'record' | 'companyID' | 'memberID'>;

const presenceWindowMilliseconds = 45_000;
const stunServer = { urls: 'stun:stun.cloudflare.com:3478' };

const sessionDescriptionSchema = z.object({ type: z.enum(['offer', 'answer']), sdp: z.string().min(1).max(200_000) }).strict();

const trackSchema = z.discriminatedUnion('location', [
	z.object({ location: z.literal('local'), mid: z.string().min(1).max(16), trackName: z.enum(meetingTrackNames) }).strict(),
	z.object({ location: z.literal('remote'), sessionId: z.string().min(1).max(128), trackName: z.enum(meetingTrackNames) }).strict()
]);

export const tracksRequestSchema = z
	.object({ sessionDescription: sessionDescriptionSchema.optional(), tracks: z.array(trackSchema).min(1).max(64) })
	.strict();

export type MeetingTracksRequest = z.infer<typeof tracksRequestSchema>;

export const renegotiationSchema = z.object({ sessionDescription: sessionDescriptionSchema }).strict();

export const attendanceStateSchema = z
	.object({ isMicrophoneOn: z.boolean().optional(), isCameraOn: z.boolean().optional() })
	.strict();

const sessionRowSchema = z.object({
	id: z.string(),
	member_id: z.string(),
	published_tracks: z.array(z.enum(meetingTrackNames)),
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
	if (data !== true) error(402, 'group meetings come with a subscription, and this company has none that pays');
}

export async function startMeeting(member: Caller): Promise<string> {
	await refuseUnlessTheCompanyPays(member);
	const { data, error: failure } = await member.record
		.from('meeting')
		.insert({ company_id: member.companyID, started_by: member.memberID })
		.select('id')
		.single();
	if (failure) error(500, failure.message);
	return z.object({ id: z.string() }).parse(data).id;
}

export async function refuseUnlessTheMeetingIsTheCompanys(member: Caller, meetingID: string): Promise<void> {
	if (!z.string().uuid().safeParse(meetingID).success) error(404, 'no meeting has that id');
	const { data, error: failure } = await member.record
		.from('meeting')
		.select('id')
		.eq('id', meetingID)
		.eq('company_id', member.companyID)
		.maybeSingle();
	if (failure) error(500, failure.message);
	if (!data) error(404, 'no meeting of this company has that id');
}

async function presentAttendees(member: Caller, meetingID: string) {
	const { data, error: failure } = await member.record
		.from('meeting_attendee')
		.select('id, member_id, published_tracks, is_microphone_on, is_camera_on, member:member_id(name)')
		.eq('meeting_id', meetingID)
		.is('left_at', null)
		.gte('seen_at', presentSince());
	if (failure) error(500, failure.message);
	return z.array(sessionRowSchema).parse(data);
}

export async function readMeeting(member: Caller, meetingID: string): Promise<MeetingRoster> {
	await refuseUnlessTheMeetingIsTheCompanys(member, meetingID);
	const attendees = await presentAttendees(member, meetingID);
	return {
		meetingID,
		attendees: attendees.map((attendee) => ({
			attendeeID: attendee.id,
			memberID: attendee.member_id,
			name: attendee.member?.name ?? '',
			tracks: attendee.published_tracks,
			isMicrophoneOn: attendee.is_microphone_on,
			isCameraOn: attendee.is_camera_on
		}))
	};
}

export async function joinMeeting(member: Caller, meetingID: string, app: SFUApp): Promise<JoinedMeeting> {
	await refuseUnlessTheCompanyPays(member);
	await refuseUnlessTheMeetingIsTheCompanys(member, meetingID);
	const attendeeID = await openSFUSession(app);
	const { error: failure } = await member.record
		.from('meeting_attendee')
		.insert({ id: attendeeID, meeting_id: meetingID, member_id: member.memberID });
	if (failure) error(500, failure.message);
	return { attendeeID, iceServers: [stunServer] };
}

async function ownPresentAttendee(member: Caller, meetingID: string, attendeeID: string) {
	const { data, error: failure } = await member.record
		.from('meeting_attendee')
		.select('published_tracks, is_microphone_on, is_camera_on')
		.eq('id', attendeeID)
		.eq('meeting_id', meetingID)
		.eq('member_id', member.memberID)
		.is('left_at', null)
		.maybeSingle();
	if (failure) error(500, failure.message);
	if (!data) error(404, 'this member is not attending that meeting');
	return z.object({ published_tracks: z.array(z.enum(meetingTrackNames)), is_microphone_on: z.boolean(), is_camera_on: z.boolean() }).parse(data);
}

export async function keepPresent(member: Caller, meetingID: string, attendeeID: string, state: AttendanceState): Promise<boolean> {
	const before = await ownPresentAttendee(member, meetingID, attendeeID);
	const { error: failure } = await member.record
		.from('meeting_attendee')
		.update({
			seen_at: new Date().toISOString(),
			...(state.isMicrophoneOn === undefined ? {} : { is_microphone_on: state.isMicrophoneOn }),
			...(state.isCameraOn === undefined ? {} : { is_camera_on: state.isCameraOn })
		})
		.eq('id', attendeeID);
	if (failure) error(500, failure.message);
	return isStateChanged(before, state);
}

function isStateChanged(before: { is_microphone_on: boolean; is_camera_on: boolean }, state: AttendanceState): boolean {
	const isMicrophoneChanged = state.isMicrophoneOn !== undefined && state.isMicrophoneOn !== before.is_microphone_on;
	const isCameraChanged = state.isCameraOn !== undefined && state.isCameraOn !== before.is_camera_on;
	return isMicrophoneChanged || isCameraChanged;
}

export async function announceMeetingChanged(environment: CompanyCallEnvironment, member: Caller): Promise<void> {
	await announceRecordChanged(environment, member.companyID, ['meeting']).catch((failure: unknown) =>
		console.error('record.change_untold', { companyID: member.companyID, subjects: ['meeting'], failure })
	);
}

export async function leaveMeeting(member: Caller, meetingID: string, attendeeID: string): Promise<void> {
	const { error: failure } = await member.record
		.from('meeting_attendee')
		.update({ left_at: new Date().toISOString() })
		.eq('id', attendeeID)
		.eq('meeting_id', meetingID)
		.eq('member_id', member.memberID)
		.is('left_at', null);
	if (failure) error(500, failure.message);
}

async function refuseUnlessEveryRemoteAttendeeIsPresent(
	member: Caller,
	meetingID: string,
	ownAttendeeID: string,
	request: MeetingTracksRequest
): Promise<void> {
	const remoteAttendeeIDs = request.tracks.flatMap((track) => (track.location === 'remote' ? [track.sessionId] : []));
	if (remoteAttendeeIDs.length === 0) return;
	const present = new Set((await presentAttendees(member, meetingID)).map((attendee) => attendee.id));
	const absent = remoteAttendeeIDs.filter((attendeeID) => attendeeID === ownAttendeeID || !present.has(attendeeID));
	if (absent.length > 0) error(403, 'a track can be received only from another attendee present in the same meeting');
}

function tracksPublishedBy(request: MeetingTracksRequest, answer: SFUAnswer): MeetingTrackName[] {
	const answered = answeredTracksSchema.safeParse(answer.body);
	const failedNames = new Set(
		(answered.success ? (answered.data.tracks ?? []) : []).filter((track) => track.errorCode).map((track) => track.trackName)
	);
	return request.tracks.flatMap((track) =>
		track.location === 'local' && !failedNames.has(track.trackName) ? [track.trackName] : []
	);
}

async function recordPublishedTracks(member: Caller, attendeeID: string, before: MeetingTrackName[], added: MeetingTrackName[]): Promise<void> {
	const published = meetingTrackNames.filter((name) => before.includes(name) || added.includes(name));
	if (published.length === before.length) return;
	const { error: failure } = await member.record.from('meeting_attendee').update({ published_tracks: published }).eq('id', attendeeID);
	if (failure) error(500, failure.message);
}

export async function addTracks(
	member: Caller,
	meetingID: string,
	attendeeID: string,
	request: MeetingTracksRequest,
	app: SFUApp
): Promise<SFUAnswer> {
	const attendee = await ownPresentAttendee(member, meetingID, attendeeID);
	await refuseUnlessEveryRemoteAttendeeIsPresent(member, meetingID, attendeeID, request);
	const answer = await addSFUTracks(app, attendeeID, request);
	if (answer.status < 300) await recordPublishedTracks(member, attendeeID, attendee.published_tracks, tracksPublishedBy(request, answer));
	return answer;
}

export async function renegotiate(
	member: Caller,
	meetingID: string,
	attendeeID: string,
	description: SessionDescription,
	app: SFUApp
): Promise<SFUAnswer> {
	await ownPresentAttendee(member, meetingID, attendeeID);
	return renegotiateSFUSession(app, attendeeID, description);
}
