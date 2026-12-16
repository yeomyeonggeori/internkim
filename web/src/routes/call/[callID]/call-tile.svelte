<script lang="ts">
	import MicOffIcon from '@lucide/svelte/icons/mic-off';
	import PersonAvatar from '$lib/components/person-avatar.svelte';

	let {
		name,
		memberID = '',
		video,
		audio = null,
		isMicrophoneOn,
		isMirrored = false
	}: {
		name: string;
		memberID?: string;
		video: MediaStream | null;
		audio?: MediaStream | null;
		isMicrophoneOn: boolean;
		isMirrored?: boolean;
	} = $props();

	function plays(element: HTMLMediaElement, stream: MediaStream | null) {
		element.srcObject = stream;
		return {
			update(next: MediaStream | null) {
				element.srcObject = next;
			}
		};
	}
</script>

<div class="bg-muted relative flex aspect-video items-center justify-center overflow-hidden rounded-xl">
	{#if video}
		<video use:plays={video} autoplay playsinline muted class={['size-full object-cover', isMirrored && '-scale-x-100']}></video>
	{:else}
		<PersonAvatar {name} {memberID} class="size-16 text-xl" />
	{/if}
	{#if audio}
		<audio use:plays={audio} autoplay></audio>
	{/if}
	<div class="absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-md bg-black/60 px-2 py-0.5 text-xs text-white">
		{#if !isMicrophoneOn}
			<MicOffIcon class="size-3 shrink-0" />
		{/if}
		<span class="truncate">{name}</span>
	</div>
</div>
