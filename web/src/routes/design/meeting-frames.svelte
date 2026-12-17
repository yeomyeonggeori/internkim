<script lang="ts">
	import { onMount } from 'svelte';
	import MeetingLobby from '$lib/components/meeting/meeting-lobby.svelte';
	import MeetingNotice from '$lib/components/meeting/meeting-notice.svelte';
	import MeetingStage from '$lib/components/meeting/meeting-stage.svelte';
	import FaceToFaceInterpretation from '$lib/components/interpretation/face-to-face-interpretation.svelte';
	import InterpretationSettingsForm from '$lib/components/interpretation/interpretation-settings.svelte';
	import type { MeetingNoticeKind, MeetingPerson, MeetingSpace, MeetingStageView, OngoingMeeting } from '$lib/meetings/meeting-view';
	import { interimCurrencyCatalogue } from '$lib/currency/currency-catalogue';
	import type { AgentActivity, ExchangeRateSnapshot, InterpretationSettings, Interpreter, Speaker, Utterance } from '$lib/interpretation/interpretation';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import DesignFrame from './design-frame.svelte';
	import DesignSection from './design-section.svelte';
	import { sampleVideoOf } from './sample-video';
	import { designText } from './text';

	let { pageID }: { pageID: string } = $props();

	const text = createPageText(designText);
	const meeting = $derived(text.meeting);

	let videos = $state<Record<string, MediaStream | null>>({});
	onMount(() => {
		videos = {
			sample: sampleVideoOf('sample', 210),
			example: sampleVideoOf('example', 30),
			specimen: sampleVideoOf('specimen', 150),
			guest: sampleVideoOf('guest', 280)
		};
	});

	const minute = 60 * 1000;
	const startedAt = new Date(Date.now() - 23 * minute - 41 * 1000);
	const spokenAt = (minutesAgo: number) => new Date(Date.now() - minutesAgo * minute);
	const exchangeRate: ExchangeRateSnapshot = { base: 'USD', quote: 'KRW', rate: 1382.4, asOf: spokenAt(31) };

	const doNothing = () => {};
	const loadExchangeRate = async (base: string, quote: string): Promise<ExchangeRateSnapshot> => ({ ...exchangeRate, base, quote });

	const person = (key: string, name: string, overrides: Partial<MeetingPerson> = {}): MeetingPerson => ({
		key,
		name,
		memberID: '',
		isYou: false,
		isGuest: false,
		isMicrophoneOn: true,
		isSpeaking: false,
		video: videos[key] ?? null,
		audio: null,
		...overrides
	});

	const you = $derived(person('sample', '이샘플', { isYou: true }));
	const example = $derived(person('example', '박예시'));
	const specimen = $derived(person('specimen', '최견본', { isMicrophoneOn: false }));
	const guest = $derived(person('guest', 'Sample Park', { isGuest: true, isSpeaking: true }));
	const extras = ['김예시', '정견본', 'Example Lee'].map((name, index) => person(`extra-${index}`, name, { video: null }));

	const utterance = (key: string, speakerLabel: string, language: 'ko' | 'en', minutesAgo: number, said: string, translation: string, overrides: Partial<Utterance> = {}): Utterance => ({
		key,
		speakerLabel,
		language,
		spokenAt: spokenAt(minutesAgo),
		text: said,
		translation,
		conversions: [],
		isFinal: true,
		...overrides
	});

	const conversation: Utterance[] = [
		utterance('u1', 'A', 'ko', 6, '다음 분기 계약 금액은 천만 원으로 생각하고 있어요.', "We're looking at 10 million won (about $7,234) for next quarter's contract.", {
			conversions: [{ original: '₩10,000,000', converted: '$7,234' }]
		}),
		utterance('u2', 'B', 'en', 5, 'That works for us. Could we start in March?', '저희는 좋습니다. 3월에 시작할 수 있을까요?'),
		utterance('u3', 'C', 'ko', 4, '네, 3월 첫 주로 일정을 잡을게요. 착수금은 이백만 원이에요.', "Sure, we'll set it for the first week of March. The deposit is 2 million won (about $1,447).", {
			conversions: [{ original: '₩2,000,000', converted: '$1,447' }]
		}),
		utterance('u4', 'D', 'en', 1, "Great. I'll send the draft by Friday", '', { isFinal: false })
	];
	const speaker = (label: string, guess: Speaker['guess'] = null, confirmedName: string | null = null): Speaker => ({ label, guess, confirmedName });
	const meetingSpeakers: Speaker[] = [
		speaker('A', null, '이샘플'),
		speaker('B', { name: 'Sample Park', probability: 0.92 }),
		speaker('C', { name: '박예시', probability: 0.81 }),
		speaker('D', { name: 'Sample Park', probability: 0.34 })
	];
	const voices: Speaker[] = ['A', 'B', 'C', 'D'].map((label) => speaker(label));

	const koreanOnly: Utterance[] = [
		utterance('k1', 'A', 'ko', 3, '지난주 회의에서 정한 일정대로 가면 될 것 같아요.', ''),
		utterance('k2', 'B', 'ko', 2, '디자인 시안은 수요일까지 공유할게요.', ''),
		utterance('k3', 'B', 'ko', 1, '피드백은 목요일 오전까지 주시면 반영할 수 있어요', '', { isFinal: false })
	];

	const consecutive: InterpretationSettings = { isTranscribing: true, mode: 'consecutive', languages: ['ko', 'en'], tone: 'professional', exchangeRate };
	const simultaneous: InterpretationSettings = { ...consecutive, mode: 'simultaneous', exchangeRate: null };
	const off: InterpretationSettings = { ...consecutive, mode: 'off', exchangeRate: null };
	const notTranscribing: InterpretationSettings = { ...consecutive, isTranscribing: false };

	const sampleInterpreter = (activity: AgentActivity, settings: InterpretationSettings, utterances: Utterance[], speakers: Speaker[], speakingKey: string | null = null): Interpreter => ({
		activity,
		settings,
		utterances,
		speakers,
		speakingKey,
		currencies: interimCurrencyCatalogue,
		skip: doNothing,
		replay: doNothing,
		applySettings: doNothing,
		loadExchangeRate
	});
	const listening = sampleInterpreter('listening', off, koreanOnly, [speaker('A', { name: '박예시', probability: 0.88 }), speaker('B')]);
	const interpreting = sampleInterpreter('speaking', consecutive, conversation, meetingSpeakers, 'u3');
	const noting = sampleInterpreter('listening', off, conversation, meetingSpeakers);
	const sampleMeeting = (people: MeetingPerson[], spaces: MeetingSpace[] = []): OngoingMeeting => ({
		title: meeting.sampleTitle,
		startedAt,
		people,
		spaces: { list: spaces, shareWith: doNothing, leave: doNothing },
		isMicrophoneOn: true,
		isCameraOn: true,
		setMicrophone: doNothing,
		setCamera: doNothing,
		copyLink: doNothing,
		leave: doNothing
	});

	const meetingRoom: MeetingSpace = { key: 'room', personKeys: ['sample', 'example', 'specimen'], audibleKey: 'example', playbackKey: 'specimen', evidence: 'ultrasound' };
	const roomPeople = $derived([you, { ...example, isSpeaking: true }, { ...specimen, isMicrophoneOn: true }, { ...guest, isSpeaking: false }]);

	const notices: MeetingNoticeKind[] = ['unpaid', 'missing', 'unconfigured', 'expired', 'left'];
</script>

{#snippet stage(people: MeetingPerson[], interpreter: Interpreter | null, initialView: Partial<MeetingStageView> = {}, spaces: MeetingSpace[] = [])}
	<MeetingStage meeting={sampleMeeting(people, spaces)} {interpreter} {initialView} />
{/snippet}

<DesignSection {pageID} title={meeting.lobbySection} description={meeting.lobbySectionDescription}>
	<DesignFrame id="meeting-lobby" source="meeting/meeting-lobby.svelte" name={meeting.lobbyTitle} note={meeting.lobbyCondition} class="h-[30rem] w-[60rem] p-0" isContained>
		{#snippet children()}
			<MeetingLobby preview={you} peopleInTheMeeting={['박예시', '최견본']} hasAgent isJoining={false} areDevicesRefused={false} onMicrophoneChange={doNothing} onCameraChange={doNothing} onJoin={doNothing} onBack={doNothing} />
		{/snippet}
	</DesignFrame>
	<DesignFrame id="meeting-lobby-guest" source="meeting/meeting-lobby.svelte" name={meeting.lobbyGuestTitle} note={meeting.lobbyGuestCondition} class="h-[30rem] w-[60rem] p-0" isContained>
		{#snippet children()}
			<MeetingLobby preview={guest} peopleInTheMeeting={['이샘플', '박예시']} hasAgent guestOf="샘플컴퍼니" isJoining={false} areDevicesRefused={false} onMicrophoneChange={doNothing} onCameraChange={doNothing} onJoin={doNothing} />
		{/snippet}
	</DesignFrame>
	<DesignFrame id="meeting-lobby-nearby" source="meeting/meeting-lobby.svelte" name={meeting.lobbyNearbyTitle} note={meeting.lobbyNearbyCondition} class="h-[30rem] w-[60rem] p-0" isContained>
		{#snippet children()}
			<MeetingLobby preview={you} peopleInTheMeeting={['박예시', '최견본', 'Sample Park']} nearbyPeople={['최견본']} hasAgent isJoining={false} areDevicesRefused={false} onMicrophoneChange={doNothing} onCameraChange={doNothing} onJoin={doNothing} onJoinSeparately={doNothing} onBack={doNothing} />
		{/snippet}
	</DesignFrame>
	<DesignFrame id="meeting-lobby-refused" source="meeting/meeting-lobby.svelte" name={meeting.lobbyRefusedTitle} note={meeting.lobbyRefusedCondition} class="h-[46rem] w-[24rem] p-0" isContained>
		{#snippet children()}
			<MeetingLobby preview={person('sample', '이샘플', { isYou: true, video: null, isMicrophoneOn: false })} peopleInTheMeeting={[]} hasAgent isJoining={false} areDevicesRefused onMicrophoneChange={doNothing} onCameraChange={doNothing} onJoin={doNothing} onBack={doNothing} />
		{/snippet}
	</DesignFrame>
</DesignSection>

<DesignSection {pageID} title={meeting.stageSection} description={meeting.stageSectionDescription}>
	<DesignFrame id="meeting-captions" source="meeting/meeting-stage.svelte" name={meeting.captionsTitle} note={meeting.captionsCondition} class="h-[36rem] w-[64rem] p-0" isContained>
		{#snippet children()}{@render stage([you, example, specimen], listening)}{/snippet}
	</DesignFrame>
	<DesignFrame id="meeting-interpreting" source="meeting/meeting-stage.svelte" name={meeting.interpretingTitle} note={meeting.interpretingCondition} class="h-[36rem] w-[64rem] p-0" isContained>
		{#snippet children()}{@render stage([you, guest, example, specimen], interpreting)}{/snippet}
	</DesignFrame>
	<DesignFrame id="meeting-interpreting-expanded" source="meeting/meeting-stage.svelte" name={meeting.expandedTitle} note={meeting.expandedCondition} class="h-[36rem] w-[64rem] p-0" isContained>
		{#snippet children()}{@render stage([you, guest, example, specimen], interpreting, { interpretationView: 'expanded' })}{/snippet}
	</DesignFrame>
	<DesignFrame id="meeting-many" source="meeting/meeting-stage.svelte" name={meeting.manyTitle} note={meeting.manyCondition} class="h-[36rem] w-[64rem] p-0" isContained>
		{#snippet children()}{@render stage([you, example, specimen, guest, ...extras], listening)}{/snippet}
	</DesignFrame>
	<DesignFrame id="meeting-transcript" source="meeting/meeting-transcript.svelte" name={meeting.transcriptTitle} note={meeting.transcriptCondition} class="h-[36rem] w-[64rem] p-0" isContained>
		{#snippet children()}{@render stage([you, guest, example], noting, { panel: 'transcript' })}{/snippet}
	</DesignFrame>
	<DesignFrame id="meeting-people" source="meeting/meeting-people.svelte" name={meeting.peopleTitle} note={meeting.peopleCondition} class="h-[36rem] w-[64rem] p-0" isContained>
		{#snippet children()}{@render stage([you, guest, example, specimen], listening, { panel: 'people' })}{/snippet}
	</DesignFrame>
	<DesignFrame id="meeting-space" source="meeting/meeting-stage.svelte" name={meeting.spaceTitle} note={meeting.spaceCondition} class="h-[36rem] w-[64rem] p-0" isContained>
		{#snippet children()}{@render stage(roomPeople, listening, {}, [meetingRoom])}{/snippet}
	</DesignFrame>
	<DesignFrame id="meeting-space-people" source="meeting/meeting-people.svelte" name={meeting.spacePeopleTitle} note={meeting.spacePeopleCondition} class="h-[36rem] w-[64rem] p-0" isContained>
		{#snippet children()}{@render stage(roomPeople, listening, { panel: 'people' }, [meetingRoom])}{/snippet}
	</DesignFrame>
	<DesignFrame id="meeting-mobile" source="meeting/meeting-stage.svelte" name={meeting.mobileTitle} note={meeting.mobileCondition} class="h-[46rem] w-[24rem] p-0" isContained>
		{#snippet children()}{@render stage([you, guest, example], interpreting)}{/snippet}
	</DesignFrame>
</DesignSection>

<DesignSection {pageID} title={meeting.settingsSection} description={meeting.settingsSectionDescription}>
	{#each [consecutive, simultaneous, off] as settings (settings.mode)}
		<DesignFrame id="interpretation-settings-{settings.mode}" source="interpretation/interpretation-settings.svelte" name={meeting.settingsTitles[settings.mode]} class="w-[24rem]">
			{#snippet children()}
				<InterpretationSettingsForm interpreter={sampleInterpreter('listening', settings, [], [])} onClose={doNothing} />
			{/snippet}
		</DesignFrame>
	{/each}
	<DesignFrame id="interpretation-settings-no-transcript" source="interpretation/interpretation-settings.svelte" name={meeting.settingsNoTranscriptTitle} class="w-[24rem]">
		{#snippet children()}
			<InterpretationSettingsForm interpreter={sampleInterpreter('resting', notTranscribing, [], [])} onClose={doNothing} />
		{/snippet}
	</DesignFrame>
</DesignSection>

<DesignSection {pageID} title={meeting.faceSection} description={meeting.faceSectionDescription}>
	<DesignFrame id="face-empty" source="interpretation/face-to-face-interpretation.svelte" name={meeting.faceEmptyTitle} note={meeting.faceEmptyCondition} class="h-[46rem] w-[24rem] p-0" isContained>
		{#snippet children()}
			<FaceToFaceInterpretation interpreter={sampleInterpreter('listening', consecutive, [], [])} onEnd={doNothing} />
		{/snippet}
	</DesignFrame>
	<DesignFrame id="face-speaking" source="interpretation/face-to-face-interpretation.svelte" name={meeting.faceSpeakingTitle} note={meeting.faceSpeakingCondition} class="h-[46rem] w-[24rem] p-0" isContained>
		{#snippet children()}
			<FaceToFaceInterpretation interpreter={sampleInterpreter('speaking', consecutive, conversation.slice(0, 3), voices, 'u3')} onEnd={doNothing} />
		{/snippet}
	</DesignFrame>
	<DesignFrame id="face-hearing" source="interpretation/face-to-face-interpretation.svelte" name={meeting.faceHearingTitle} note={meeting.faceHearingCondition} class="h-[46rem] w-[24rem] p-0" isContained>
		{#snippet children()}
			<FaceToFaceInterpretation interpreter={sampleInterpreter('listening', consecutive, conversation, voices)} onEnd={doNothing} />
		{/snippet}
	</DesignFrame>
	<DesignFrame id="face-resting" source="interpretation/face-to-face-interpretation.svelte" name={meeting.faceRestingTitle} note={meeting.faceRestingCondition} class="h-[46rem] w-[24rem] p-0" isContained>
		{#snippet children()}
			<FaceToFaceInterpretation interpreter={sampleInterpreter('resting', notTranscribing, conversation, voices)} onEnd={doNothing} />
		{/snippet}
	</DesignFrame>
	<DesignFrame id="face-wide" source="interpretation/face-to-face-interpretation.svelte" name={meeting.faceWideTitle} note={meeting.faceWideCondition} class="h-[36rem] w-[64rem] p-0" isContained>
		{#snippet children()}
			<FaceToFaceInterpretation interpreter={sampleInterpreter('speaking', consecutive, conversation, voices, 'u3')} onEnd={doNothing} />
		{/snippet}
	</DesignFrame>
</DesignSection>

<DesignSection {pageID} title={meeting.noticeSection} description={meeting.noticeSectionDescription}>
	{#each notices as kind (kind)}
		<DesignFrame id="meeting-notice-{kind}" source="meeting/meeting-notice.svelte" name={meeting.noticeTitles[kind]} class="w-[24rem]">
			{#snippet children()}
				<MeetingNotice {kind} onBack={doNothing} onRejoin={kind === 'left' ? doNothing : undefined} />
			{/snippet}
		</DesignFrame>
	{/each}
</DesignSection>
