<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import MeetingLobby from '$lib/components/meeting/meeting-lobby.svelte';
	import MeetingNotice from '$lib/components/meeting/meeting-notice.svelte';
	import MeetingStage from '$lib/components/meeting/meeting-stage.svelte';
	import { MeetingRefused } from '$lib/meetings/meeting-api';
	import { MeetingConnection } from '$lib/meetings/meeting-connection.svelte';
	import { MeetingRoomInterpreter, type MeetingRoomNotice } from '$lib/meetings/meeting-room.svelte';
	import { interpretationText } from '$lib/i18n/interpretation-text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import type { MeetingNoticeKind, MeetingPerson, OngoingMeeting } from '$lib/meetings/meeting-view';
	import { companyPathOf, companySlugOf } from '$lib/company-path';
	import { meetingText } from '$lib/i18n/meeting-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	type Refusal = Exclude<MeetingNoticeKind, 'left' | 'expired'>;

	const text = createPageText(meetingText);
	const interpretation = createPageText(interpretationText);
	const connection = new MeetingConnection(page.params.meetingID ?? '');
	const interpreter = new MeetingRoomInterpreter(page.params.meetingID ?? '', tellNotice, {
		modeWhenUnchosen: 'simultaneous',
		listeningLanguage: currentLocale.value
	});
	const refusalOfStatus: Record<number, Refusal> = { 402: 'unpaid', 404: 'missing', 503: 'unconfigured' };
	const startedAt = new Date();

	let refusal = $state<Refusal | null>(null);
	let hasOpenedDevices = $state(false);

	const you: MeetingPerson = $derived({
		key: connection.attendeeID || 'you',
		name: connection.attendees.find((attendee) => attendee.attendeeID === connection.attendeeID)?.name ?? text.you,
		memberID: '',
		isYou: true,
		isGuest: false,
		isMicrophoneOn: connection.isMicrophoneOn,
		isSpeaking: false,
		video: connection.localVideo,
		audio: null
	});
	const others: MeetingPerson[] = $derived(
		connection.others.map((attendee) => {
			const media = connection.received.get(attendee.attendeeID);
			return {
				key: attendee.attendeeID,
				name: attendee.name,
				memberID: attendee.memberID,
				isYou: false,
				isGuest: false,
				isMicrophoneOn: attendee.isMicrophoneOn,
				isSpeaking: false,
				video: attendee.isCameraOn ? (media?.video ?? null) : null,
				audio: media?.audio ?? null
			};
		})
	);
	const meeting: OngoingMeeting = {
		title: text.title,
		startedAt,
		spaces: null,
		get people() {
			return [you, ...others];
		},
		get isMicrophoneOn() {
			return connection.isMicrophoneOn;
		},
		get isCameraOn() {
			return connection.isCameraOn;
		},
		setMicrophone: (isOn) => void connection.setMicrophone(isOn),
		setCamera: (isOn) => void connection.setCamera(isOn),
		copyLink: () => void copyLink(),
		leave: () => void connection.leave().catch(console.warn)
	};
	const peopleInTheMeeting = $derived(connection.attendees.map((attendee) => attendee.name).filter(Boolean));

	onMount(() => {
		void connection.openDevices().then(() => (hasOpenedDevices = true));
		void connection.refresh().catch(noteFailure);
		connection.watch();
		const leaveAsThePageCloses = () => connection.leaveAsThePageCloses();
		window.addEventListener('pagehide', leaveAsThePageCloses);
		return () => {
			window.removeEventListener('pagehide', leaveAsThePageCloses);
			void connection.leave().catch(console.warn);
			interpreter.end();
		};
	});

	$effect(() => {
		if (connection.phase === 'joined') void interpreter.start().catch((failure: unknown) => console.warn('the interpreter did not start', failure));
		if (connection.phase === 'left') interpreter.end();
	});

	$effect(() => interpreter.setMicrophone(connection.isMicrophoneOn));

	function tellNotice(notice: MeetingRoomNotice): void {
		if (notice.kind === 'microphone') toast.error(interpretation.faceMicrophoneRefused);
		if (notice.kind === 'unreachable') toast.error(interpretation.faceUnreachable);
		if (notice.kind === 'refused') toast.error(interpretation.faceRefused.replace('{reason}', notice.reason));
	}

	function noteFailure(failure: unknown): void {
		const known = failure instanceof MeetingRefused ? refusalOfStatus[failure.status] : undefined;
		if (known) {
			refusal = known;
			return;
		}
		console.warn('the meeting failed', failure);
		toast.error(text.joinFailed);
	}

	function goBack(): void {
		if (history.length > 1) history.back();
		else void goto(companyPathOf(companySlugOf(page.url.pathname), '/messenger'));
	}

	async function copyLink(): Promise<void> {
		await navigator.clipboard.writeText(page.url.href);
		toast.success(text.linkCopied);
	}
</script>

<svelte:head>
	<title>{text.title}</title>
</svelte:head>

<main class="bg-background flex h-dvh flex-col">
	{#if refusal}
		<MeetingNotice kind={refusal} onBack={goBack} />
	{:else if connection.phase === 'left'}
		<MeetingNotice kind="left" onBack={goBack} onRejoin={() => location.reload()} />
	{:else if connection.phase === 'joined'}
		<MeetingStage {meeting} {interpreter} />
	{:else}
		<MeetingLobby
			preview={you}
			{peopleInTheMeeting}
			hasAgent={true}
			isJoining={connection.phase === 'joining'}
			areDevicesRefused={hasOpenedDevices && !connection.isMicrophoneOn && !connection.isCameraOn}
			onMicrophoneChange={meeting.setMicrophone}
			onCameraChange={meeting.setCamera}
			onJoin={() => void connection.join().catch(noteFailure)}
			onBack={goBack}
		/>
	{/if}
</main>
