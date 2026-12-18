import { SvelteMap } from 'svelte/reactivity';
import { recordChangedEventKind, type CompanyEvent } from '$lib/company-event';
import { onCompanyEvent } from '$lib/host-bridge';
import { isRelayResumed } from '$lib/messenger/relay-resumed';
import { memberAccessToken } from '$lib/public-api-call';
import {
	addTracks,
	joinMeeting,
	keepAttendance,
	leaveMeeting,
	leaveMeetingAsThePageCloses,
	readMeeting,
	renegotiate,
	type MeetingAttendee
} from './meeting-api';
import type { MeetingTrackName } from './meeting-tracks';

export type MeetingPhase = 'ready' | 'joining' | 'joined' | 'left';

export type ReceivedMedia = { audio: MediaStream | null; video: MediaStream | null };

type WantedTrack = { attendeeID: string; trackName: MeetingTrackName };

type LocalTracks = { audio: MediaStreamTrack | null; video: MediaStreamTrack | null };

const heartbeatMilliseconds = 15_000;
const videoConstraints: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 } };

async function trackOf(constraints: MediaStreamConstraints): Promise<MediaStreamTrack | null> {
	try {
		const stream = await navigator.mediaDevices.getUserMedia(constraints);
		return stream.getTracks()[0] ?? null;
	} catch (refusal) {
		console.warn('a media device was not opened', refusal);
		return null;
	}
}

function streamOf(track: MediaStreamTrack | null): MediaStream | null {
	return track ? new MediaStream([track]) : null;
}

function trackNameOf(track: MediaStreamTrack | null): MeetingTrackName {
	return track?.kind === 'video' ? 'video' : 'audio';
}

function isAMeetingChange(event: CompanyEvent): boolean {
	return event.kind === recordChangedEventKind && (event.subjects ?? []).includes('meeting');
}

function keyOf(wanted: WantedTrack): string {
	return `${wanted.attendeeID}:${wanted.trackName}`;
}

export class MeetingConnection {
	phase = $state<MeetingPhase>('ready');
	attendees = $state<MeetingAttendee[]>([]);
	isMicrophoneOn = $state(false);
	isCameraOn = $state(false);
	localVideo = $state<MediaStream | null>(null);
	attendeeID = $state('');
	readonly received = new SvelteMap<string, ReceivedMedia>();

	private readonly localTracks: LocalTracks = { audio: null, video: null };
	private readonly requestedTracks = new Set<string>();
	private readonly ownerOfMid = new Map<string, string>();
	private peer: RTCPeerConnection | null = null;
	private videoSender: RTCRtpSender | null = null;
	private negotiation: Promise<unknown> = Promise.resolve();
	private accessToken = '';
	private heartbeat: ReturnType<typeof setInterval> | undefined;
	private stopListening: (() => void) | null = null;

	constructor(readonly meetingID: string) {}

	get others(): MeetingAttendee[] {
		return this.attendees.filter((attendee) => attendee.attendeeID !== this.attendeeID);
	}

	watch(): void {
		this.stopListening = onCompanyEvent((event) => {
			if (isAMeetingChange(event) || isRelayResumed(event)) void this.refresh().catch(console.warn);
		});
		this.heartbeat = setInterval(() => void this.beat(), heartbeatMilliseconds);
	}

	async openDevices(): Promise<void> {
		this.localTracks.audio = await trackOf({ audio: true });
		this.localTracks.video = await trackOf({ video: videoConstraints });
		this.isMicrophoneOn = this.localTracks.audio !== null;
		this.isCameraOn = this.localTracks.video !== null;
		this.localVideo = streamOf(this.localTracks.video);
	}

	async refresh(): Promise<void> {
		this.attendees = await readMeeting(this.meetingID);
		if (this.phase !== 'joined') return;
		const wanted = this.others
			.flatMap((attendee) => attendee.tracks.map((trackName) => ({ attendeeID: attendee.attendeeID, trackName })))
			.filter((track) => !this.requestedTracks.has(keyOf(track)));
		if (wanted.length === 0) return;
		for (const track of wanted) this.requestedTracks.add(keyOf(track));
		await this.receive(wanted).catch((failure: unknown) => {
			for (const track of wanted) this.requestedTracks.delete(keyOf(track));
			throw failure;
		});
	}

	async join(): Promise<void> {
		this.phase = 'joining';
		try {
			this.accessToken = await memberAccessToken();
			const joined = await joinMeeting(this.meetingID);
			this.attendeeID = joined.attendeeID;
			this.peer = new RTCPeerConnection({ iceServers: joined.iceServers, bundlePolicy: 'max-bundle' });
			this.peer.ontrack = (event) => this.arrived(event);
			const tracks = [this.localTracks.audio, this.localTracks.video].filter((track) => track !== null);
			if (tracks.length > 0) await this.publish(tracks);
			this.phase = 'joined';
			await this.report();
			await this.refresh();
		} catch (failure) {
			await this.abandonJoining();
			throw failure;
		}
	}

	async setMicrophone(isOn: boolean): Promise<void> {
		if (isOn && !this.localTracks.audio) {
			this.localTracks.audio = await trackOf({ audio: true });
			if (this.localTracks.audio && this.phase === 'joined') await this.publish([this.localTracks.audio]);
		}
		if (this.localTracks.audio) this.localTracks.audio.enabled = isOn;
		this.isMicrophoneOn = isOn && this.localTracks.audio !== null;
		await this.report();
	}

	async setCamera(isOn: boolean): Promise<void> {
		if (isOn) await this.openCamera();
		else await this.closeCamera();
		this.isCameraOn = this.localTracks.video !== null;
		this.localVideo = streamOf(this.localTracks.video);
		await this.report();
	}

	async leave(): Promise<void> {
		const wasJoined = this.phase === 'joined';
		this.phase = 'left';
		this.stop();
		if (wasJoined) await leaveMeeting(this.meetingID, this.attendeeID);
	}

	leaveAsThePageCloses(): void {
		if (this.phase === 'joined') leaveMeetingAsThePageCloses(this.meetingID, this.attendeeID, this.accessToken);
		this.phase = 'left';
		this.stop();
	}

	private async openCamera(): Promise<void> {
		const track = await trackOf({ video: videoConstraints });
		if (!track) return;
		this.localTracks.video = track;
		if (this.videoSender) await this.videoSender.replaceTrack(track);
		else if (this.phase === 'joined') await this.publish([track]);
	}

	private async closeCamera(): Promise<void> {
		this.localTracks.video?.stop();
		this.localTracks.video = null;
		await this.videoSender?.replaceTrack(null);
	}

	private negotiate(work: (peer: RTCPeerConnection) => Promise<void>): Promise<void> {
		const peer = this.peer;
		if (!peer) return Promise.reject(new Error('the meeting has no connection to negotiate'));
		const next = this.negotiation.then(() => work(peer));
		this.negotiation = next.catch(() => undefined);
		return next;
	}

	private publish(tracks: MediaStreamTrack[]): Promise<void> {
		return this.negotiate(async (peer) => {
			const transceivers = tracks.map((track) => peer.addTransceiver(track, { direction: 'sendonly' }));
			const offer = await peer.createOffer();
			await peer.setLocalDescription(offer);
			const answer = await addTracks(this.meetingID, this.attendeeID, {
				sessionDescription: { type: 'offer', sdp: offer.sdp ?? '' },
				tracks: transceivers.map((transceiver) => ({
					location: 'local',
					mid: transceiver.mid ?? '',
					trackName: trackNameOf(transceiver.sender.track)
				}))
			});
			if (!answer.sessionDescription) throw new Error('Cloudflare Realtime took the published tracks without answering the offer');
			await peer.setRemoteDescription(answer.sessionDescription);
			const video = transceivers.find((transceiver) => transceiver.sender.track?.kind === 'video');
			if (video) this.videoSender = video.sender;
		});
	}

	private receive(wanted: WantedTrack[]): Promise<void> {
		return this.negotiate(async (peer) => {
			const answer = await addTracks(this.meetingID, this.attendeeID, {
				tracks: wanted.map((track) => ({ location: 'remote', sessionId: track.attendeeID, trackName: track.trackName }))
			});
			(answer.tracks ?? []).forEach((track, index) => {
				if (track.errorCode) this.requestedTracks.delete(keyOf(wanted[index]));
				else if (track.mid) this.ownerOfMid.set(track.mid, track.sessionId ?? wanted[index].attendeeID);
			});
			if (!answer.requiresImmediateRenegotiation || !answer.sessionDescription) return;
			await peer.setRemoteDescription(answer.sessionDescription);
			const local = await peer.createAnswer();
			await peer.setLocalDescription(local);
			await renegotiate(this.meetingID, this.attendeeID, { type: 'answer', sdp: local.sdp ?? '' });
		});
	}

	private arrived(event: RTCTrackEvent): void {
		const mid = event.transceiver.mid;
		const owner = mid ? this.ownerOfMid.get(mid) : undefined;
		if (!owner) return;
		const held = this.received.get(owner) ?? { audio: null, video: null };
		const stream = new MediaStream([event.track]);
		this.received.set(owner, event.track.kind === 'video' ? { ...held, video: stream } : { ...held, audio: stream });
	}

	private async report(): Promise<void> {
		if (this.phase !== 'joined') return;
		await keepAttendance(this.meetingID, this.attendeeID, { isMicrophoneOn: this.isMicrophoneOn, isCameraOn: this.isCameraOn });
	}

	private async beat(): Promise<void> {
		try {
			if (this.phase === 'joined') this.accessToken = await memberAccessToken();
			await this.report();
			await this.refresh();
		} catch (failure) {
			console.warn('the meeting heartbeat failed', failure);
		}
	}

	private async abandonJoining(): Promise<void> {
		const attendeeID = this.attendeeID;
		this.peer?.close();
		this.peer = null;
		this.videoSender = null;
		this.attendeeID = '';
		this.phase = 'ready';
		if (attendeeID) await leaveMeeting(this.meetingID, attendeeID).catch(console.warn);
	}

	private stop(): void {
		clearInterval(this.heartbeat);
		this.stopListening?.();
		this.stopListening = null;
		this.peer?.close();
		this.peer = null;
		this.localTracks.audio?.stop();
		this.localTracks.video?.stop();
		this.localTracks.audio = null;
		this.localTracks.video = null;
		this.localVideo = null;
		this.received.clear();
	}
}
