<script lang="ts">
	import DoorOpenIcon from '@lucide/svelte/icons/door-open';
	import LanguagesIcon from '@lucide/svelte/icons/languages';
	import Maximize2Icon from '@lucide/svelte/icons/maximize-2';
	import Minimize2Icon from '@lucide/svelte/icons/minimize-2';
	import XIcon from '@lucide/svelte/icons/x';
	import { untrack } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import * as UnderlineTabs from '$lib/components/ui/underline-tabs';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import AgentPresence from '$lib/components/interpretation/agent-presence.svelte';
	import InterpretationScript from '$lib/components/interpretation/interpretation-script.svelte';
	import InterpretationSettingsSheet from '$lib/components/interpretation/interpretation-settings-sheet.svelte';
	import { tileLayoutOf } from '$lib/meetings/meeting-layout';
	import { personInSpaceOf, spaceOf, type MeetingStageView, type OngoingMeeting } from '$lib/meetings/meeting-view';
	import { languageNameOf, type Interpreter } from '$lib/interpretation/interpretation';
	import { meetingText } from '$lib/i18n/meeting-text';
	import { interpretationText } from '$lib/i18n/interpretation-text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { cn } from '$lib/utils';
	import MeetingCaptions from './meeting-captions.svelte';
	import MeetingControls from './meeting-controls.svelte';
	import MeetingElapsed from './meeting-elapsed.svelte';
	import MeetingPeople from './meeting-people.svelte';
	import MeetingTile from './meeting-tile.svelte';
	import MeetingTranscript from './meeting-transcript.svelte';

	let {
		meeting,
		interpreter,
		initialView = {}
	}: { meeting: OngoingMeeting; interpreter: Interpreter | null; initialView?: Partial<MeetingStageView> } = $props();

	const text = createPageText(meetingText);
	const interpretation = createPageText(interpretationText);
	const tileGap = 8;
	const opening: MeetingStageView = { panel: null, interpretationView: 'pip', areCaptionsOn: true, isSettingsOpen: false, ...untrack(() => initialView) };

	let view = $state<MeetingStageView>(opening);
	let areaWidth = $state(0);
	let areaHeight = $state(0);

	const layout = $derived(tileLayoutOf(meeting.people.length, areaWidth, areaHeight, tileGap));
	const isInterpreting = $derived(interpreter !== null && interpreter.settings.mode !== 'off');
	const showsScript = $derived(isInterpreting && view.interpretationView !== 'hidden');
	const showsCaptions = $derived(interpreter !== null && view.areCaptionsOn && !isInterpreting && interpreter.utterances.length > 0);
	const peopleCount = $derived(meeting.people.length + (interpreter ? 1 : 0));
	const interpretationSummary = $derived(
		interpreter && isInterpreting
			? `${interpretation.modes[interpreter.settings.mode]} · ${interpreter.settings.languages.map((language) => languageNameOf(language, currentLocale.value)).join(' ↔ ')}`
			: ''
	);

	const you = $derived(meeting.people.find((person) => person.isYou));
	const mySpace = $derived(you ? spaceOf(meeting.spaces, you.key) : undefined);
	const spaceBanner = $derived(mySpace && you ? spaceBannerOf(mySpace.personKeys, mySpace.playbackKey, you.key) : '');

	function spaceBannerOf(personKeys: string[], playbackKey: string, yourKey: string): string {
		const nameOf = (key: string) => meeting.people.find((person) => person.key === key)?.name ?? '';
		const names = personKeys.filter((key) => key !== yourKey).map(nameOf).join(', ');
		if (playbackKey === yourKey) return text.spaceBannerHere.replace('{names}', names);
		return text.spaceBanner.replace('{names}', names).replace('{player}', nameOf(playbackKey));
	}

	function openInterpretation(): void {
		if (isInterpreting && view.interpretationView === 'hidden') view.interpretationView = 'pip';
		else view.isSettingsOpen = true;
	}
</script>

<div class="dark bg-background text-foreground @container flex h-full min-h-0 flex-col">
	<header class="flex h-12 shrink-0 items-center gap-3 px-4">
		<h1 class="truncate text-sm font-medium">{meeting.title}</h1>
		<span class="text-muted-foreground text-sm @3xl:hidden"><MeetingElapsed startedAt={meeting.startedAt} /></span>
		{#if interpreter}
			<AgentPresence activity={interpreter.activity} class="ml-auto" />
		{/if}
	</header>

	<div class="relative flex min-h-0 flex-1 gap-3 px-3">
		<div class="flex min-w-0 flex-1 flex-col gap-3">
			{#if mySpace && spaceBanner}
				<div class="bg-muted/60 flex shrink-0 items-center gap-2 rounded-md py-1.5 pr-1.5 pl-3 text-sm">
					<DoorOpenIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
					<span class="min-w-0 flex-1">{spaceBanner} <span class="text-muted-foreground">{text.spaceEvidence[mySpace.evidence]}</span></span>
					<Button variant="ghost" size="sm" onclick={() => meeting.spaces?.leave()}>{text.leaveSpace}</Button>
				</div>
			{/if}
			<div class="flex min-h-0 flex-1 items-center justify-center" bind:clientWidth={areaWidth} bind:clientHeight={areaHeight}>
				<div class="flex flex-wrap content-center justify-center" style:gap="{tileGap}px" style:max-width="{layout.columns * layout.tileWidth + (layout.columns - 1) * tileGap}px">
					{#each meeting.people as person (person.key)}
						<MeetingTile {person} inSpace={personInSpaceOf(meeting.spaces, person.key)} class="shrink-0" --tile-width="{layout.tileWidth}px" />
					{/each}
				</div>
			</div>
			{#if showsCaptions && interpreter}
				<div class="flex shrink-0 justify-center"><MeetingCaptions {interpreter} /></div>
			{/if}
		</div>

		{#if view.panel}
			<aside class="bg-card flex w-80 shrink-0 flex-col rounded-lg border @max-3xl:absolute @max-3xl:inset-0 @max-3xl:z-20 @max-3xl:w-auto @max-3xl:rounded-none">
				<UnderlineTabs.Root value={view.panel} onValueChange={(next) => (view.panel = next === 'transcript' ? 'transcript' : 'people')} class="flex min-h-0 flex-1 flex-col">
					<div class="flex items-center pr-1.5">
						<UnderlineTabs.List class="flex-1">
							{#if interpreter}<UnderlineTabs.Trigger value="transcript">{text.transcript}</UnderlineTabs.Trigger>{/if}
							<UnderlineTabs.Trigger value="people">{text.people} <span class="text-muted-foreground tabular-nums">{peopleCount}</span></UnderlineTabs.Trigger>
						</UnderlineTabs.List>
						<TooltipIconButton label={text.closePanel} variant="ghost" size="icon-sm" onclick={() => (view.panel = null)}><XIcon /></TooltipIconButton>
					</div>
					<div class="min-h-0 flex-1 overflow-y-auto p-4">
						{#if view.panel === 'transcript' && interpreter}
							<MeetingTranscript {interpreter} />
						{:else}
							<MeetingPeople people={meeting.people} spaces={meeting.spaces} agentActivity={interpreter?.activity ?? null} />
						{/if}
					</div>
				</UnderlineTabs.Root>
			</aside>
		{/if}

		{#if showsScript && interpreter}
			{@const isExpanded = view.interpretationView === 'expanded'}
			<section
				class={cn(
					'bg-card absolute z-10 flex flex-col overflow-hidden rounded-lg border shadow-lg',
					isExpanded ? 'inset-x-3 inset-y-0' : 'right-6 bottom-3 h-72 w-[min(30rem,calc(100%-3rem))]'
				)}
			>
				<header class="flex h-10 shrink-0 items-center gap-2 border-b pr-1.5 pl-3">
					<LanguagesIcon class="text-muted-foreground size-4" aria-hidden="true" />
					<span class="truncate text-xs font-medium">{interpretationSummary}</span>
					<div class="ml-auto flex items-center">
						<TooltipIconButton
							label={isExpanded ? interpretation.collapse : interpretation.expand}
							variant="ghost"
							size="icon-sm"
							onclick={() => (view.interpretationView = isExpanded ? 'pip' : 'expanded')}
						>
							{#if isExpanded}<Minimize2Icon />{:else}<Maximize2Icon />{/if}
						</TooltipIconButton>
						<TooltipIconButton label={interpretation.hide} variant="ghost" size="icon-sm" onclick={() => (view.interpretationView = 'hidden')}>
							<XIcon />
						</TooltipIconButton>
					</div>
				</header>
				<InterpretationScript {interpreter} layout="side-by-side" size={isExpanded ? 'large' : 'small'} class="min-h-0 flex-1" />
			</section>
		{/if}
	</div>

	<MeetingControls
		{meeting}
		hasAgent={interpreter !== null}
		areCaptionsOn={view.areCaptionsOn}
		{isInterpreting}
		panel={view.panel}
		{peopleCount}
		onCaptionsChange={(isOn) => (view.areCaptionsOn = isOn)}
		onOpenInterpretation={openInterpretation}
		onPanelChange={(next) => (view.panel = next)}
	>
		{#snippet summary()}
			<MeetingElapsed startedAt={meeting.startedAt} />
			{#if interpretationSummary}
				<span aria-hidden="true">·</span>
				<button type="button" class="hover:text-foreground truncate" onclick={() => (view.isSettingsOpen = true)}>{interpretationSummary}</button>
			{/if}
		{/snippet}
	</MeetingControls>
</div>

{#if interpreter}
	<InterpretationSettingsSheet {interpreter} bind:open={view.isSettingsOpen} class="dark bg-background text-foreground" />
{/if}
