<script lang="ts">
	import VideoIcon from '@lucide/svelte/icons/video';
	import { meetingText } from '$lib/i18n/meeting-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let { path }: { path: string } = $props();

	const text = createPageText(meetingText);
</script>

<a
	href={path}
	class="bg-card text-card-foreground hover:bg-accent flex w-full max-w-[min(70%,20rem)] items-center gap-3 self-start rounded-lg border px-3 py-2 no-underline transition-colors group-data-[align=end]/message:self-end"
>
	<span class="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-full">
		<VideoIcon class="size-4" />
	</span>
	<span class="flex-1 text-sm font-medium">{text.title}</span>
	<span class="text-primary text-sm font-medium">{text.cardAction}</span>
</a>
