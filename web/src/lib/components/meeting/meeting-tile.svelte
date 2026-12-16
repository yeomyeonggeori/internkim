<script lang="ts">
	import DoorOpenIcon from '@lucide/svelte/icons/door-open';
	import MicOffIcon from '@lucide/svelte/icons/mic-off';
	import Volume2Icon from '@lucide/svelte/icons/volume-2';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import type { MeetingPerson, PersonInSpace } from '$lib/meetings/meeting-view';
	import { meetingText } from '$lib/i18n/meeting-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { cn } from '$lib/utils';

	let { person, inSpace = null, class: className }: { person: MeetingPerson; inSpace?: PersonInSpace | null; class?: string } = $props();

	const text = createPageText(meetingText);
	const label = $derived(person.isYou ? `${person.name} (${text.you})` : person.name);

	function plays(element: HTMLMediaElement, stream: MediaStream | null) {
		element.srcObject = stream;
		return {
			update(next: MediaStream | null) {
				element.srcObject = next;
			}
		};
	}
</script>

<div style:width="var(--tile-width, auto)" class={cn('bg-muted relative flex aspect-video items-center justify-center overflow-hidden rounded-lg', className)}>
	{#if person.video}
		<video use:plays={person.video} autoplay playsinline muted class={cn('size-full object-cover', person.isYou && '-scale-x-100')}></video>
	{:else}
		<PersonAvatar name={person.name} memberID={person.memberID} seed={person.key} class="size-14 text-xl @3xl:size-20 @3xl:text-2xl" />
	{/if}
	{#if person.audio}
		<audio use:plays={person.audio} autoplay></audio>
	{/if}
	<div
		aria-hidden="true"
		class={cn('pointer-events-none absolute inset-0 rounded-lg ring-2 ring-inset transition-shadow', person.isSpeaking ? 'ring-foreground/80' : 'ring-transparent')}
	></div>
	<div class="absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-md bg-black/55 px-2 py-1 text-xs font-medium text-white backdrop-blur-sm">
		{#if !person.isMicrophoneOn}
			<MicOffIcon class="size-3.5 shrink-0" aria-label={text.microphoneOff} />
		{/if}
		<span class="truncate">{label}</span>
		{#if person.isGuest}
			<span class="shrink-0 text-white/65">{text.guest}</span>
		{/if}
		{#if inSpace}
			<DoorOpenIcon class="size-3.5 shrink-0 text-white/65" aria-label={text.sameSpace} />
		{/if}
		{#if inSpace?.playsSound}
			<Volume2Icon class="size-3.5 shrink-0 text-white/65" aria-label={text.playsSound} />
		{/if}
	</div>
</div>
