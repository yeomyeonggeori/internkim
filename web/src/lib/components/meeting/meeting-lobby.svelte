<script lang="ts">
	import DoorOpenIcon from '@lucide/svelte/icons/door-open';
	import MicIcon from '@lucide/svelte/icons/mic';
	import MicOffIcon from '@lucide/svelte/icons/mic-off';
	import NotebookPenIcon from '@lucide/svelte/icons/notebook-pen';
	import VideoIcon from '@lucide/svelte/icons/video';
	import VideoOffIcon from '@lucide/svelte/icons/video-off';
	import { Button } from '$lib/components/ui/button';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import PersonAvatarStack from '$lib/components/person-avatar-stack.svelte';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import type { MeetingPerson } from '$lib/meetings/meeting-view';
	import { meetingText } from '$lib/i18n/meeting-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import MeetingTile from './meeting-tile.svelte';

	let {
		preview,
		peopleInTheMeeting,
		hasAgent,
		guestOf = '',
		guestName = $bindable(''),
		nearbyPeople = [],
		isJoining,
		areDevicesRefused,
		onMicrophoneChange,
		onCameraChange,
		onJoin,
		onJoinSeparately,
		onBack
	}: {
		preview: MeetingPerson;
		peopleInTheMeeting: string[];
		hasAgent: boolean;
		guestOf?: string;
		guestName?: string;
		nearbyPeople?: string[];
		isJoining: boolean;
		areDevicesRefused: boolean;
		onMicrophoneChange: (isOn: boolean) => void;
		onCameraChange: (isOn: boolean) => void;
		onJoin: () => void;
		onJoinSeparately?: () => void;
		onBack?: () => void;
	} = $props();

	const text = createPageText(meetingText);
	const fieldID = $props.id();
	const isGuest = $derived(guestOf !== '');
	const title = $derived(isGuest ? text.guestTitle.replace('{company}', guestOf) : text.readyTitle);
	const peopleLine = $derived(peopleInTheMeeting.length > 0 ? text.peopleIn.replace('{names}', peopleInTheMeeting.join(', ')) : text.nobodyYet);
	const canJoin = $derived(!isJoining && (!isGuest || guestName.trim() !== ''));
</script>

<div class="@container flex min-h-full items-center justify-center p-6">
	<div class="grid w-full max-w-5xl items-center gap-8 @3xl:grid-cols-[minmax(0,1fr)_20rem] @3xl:gap-12">
		<div class="grid gap-3">
			<div class="dark"><MeetingTile person={preview} class="w-full" /></div>
			<div class="flex justify-center gap-2">
				<TooltipIconButton
					label={preview.isMicrophoneOn ? text.turnMicrophoneOff : text.turnMicrophoneOn}
					variant={preview.isMicrophoneOn ? 'secondary' : 'destructive'}
					size="icon-lg"
					onclick={() => onMicrophoneChange(!preview.isMicrophoneOn)}
				>
					{#if preview.isMicrophoneOn}<MicIcon />{:else}<MicOffIcon />{/if}
				</TooltipIconButton>
				<TooltipIconButton
					label={preview.video ? text.turnCameraOff : text.turnCameraOn}
					variant={preview.video ? 'secondary' : 'destructive'}
					size="icon-lg"
					onclick={() => onCameraChange(!preview.video)}
				>
					{#if preview.video}<VideoIcon />{:else}<VideoOffIcon />{/if}
				</TooltipIconButton>
			</div>
			{#if areDevicesRefused}
				<p class="text-destructive text-center text-sm">{text.noDevices}</p>
			{/if}
		</div>

		<div class="grid gap-6">
			<div class="grid gap-2">
				<h1 class="text-2xl font-semibold tracking-tight">{title}</h1>
				<div class="text-muted-foreground flex items-center gap-2 text-sm">
					{#if peopleInTheMeeting.length > 0}
						<PersonAvatarStack people={peopleInTheMeeting.map((name) => ({ name, seed: name }))} avatarClass="size-6 border-2 border-background" />
					{/if}
					<span>{peopleLine}</span>
				</div>
			</div>
			{#if isGuest}
				<Field.Field>
					<Field.Label for="{fieldID}-name">{text.guestNameLabel}</Field.Label>
					<Input id="{fieldID}-name" bind:value={guestName} placeholder={text.guestNamePlaceholder} autocomplete="name" />
				</Field.Field>
			{/if}
			{#if nearbyPeople.length > 0}
				<p class="bg-muted/60 flex gap-2 rounded-md px-3 py-2.5 text-sm leading-relaxed">
					<DoorOpenIcon class="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
					{text.lobbyNearby.replace('{names}', nearbyPeople.join(', '))}
				</p>
			{/if}
			<div class="grid gap-2">
				<Button size="lg" onclick={onJoin} disabled={!canJoin}><VideoIcon />{isJoining ? text.joining : text.join}</Button>
				{#if nearbyPeople.length > 0 && onJoinSeparately}
					<Button variant="outline" size="lg" onclick={onJoinSeparately} disabled={!canJoin}>{text.joinSeparately}</Button>
				{/if}
				{#if onBack}
					<Button variant="ghost" size="lg" onclick={onBack}>{text.back}</Button>
				{/if}
			</div>
			{#if hasAgent}
				<p class="text-muted-foreground flex gap-2 text-xs leading-relaxed">
					<NotebookPenIcon class="mt-px size-4 shrink-0" aria-hidden="true" />
					{isGuest ? text.guestRecordingNotice : text.recordingNotice}
				</p>
			{/if}
		</div>
	</div>
</div>
