<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import LanguagesIcon from '@lucide/svelte/icons/languages';
	import { Button } from '$lib/components/ui/button';
	import { MeetingRefused, startMeeting } from '$lib/meetings/meeting-api';
	import { meetingPathOf } from '$lib/meetings/meeting-link';
	import { interpretationText } from '$lib/i18n/interpretation-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	const text = createPageText(interpretationText);
	let isStarting = $state(false);

	async function start(): Promise<void> {
		isStarting = true;
		try {
			await goto(`${meetingPathOf(page.url.pathname, await startMeeting())}/in-person`, { replaceState: true });
		} catch (failure) {
			console.warn('an in-person interpretation did not start', failure);
			toast.error(failure instanceof MeetingRefused && failure.status === 402 ? text.faceUnpaid : text.faceStartFailed);
			isStarting = false;
		}
	}
</script>

<svelte:head>
	<title>{text.faceTitle}</title>
</svelte:head>

<main class="bg-background flex h-dvh items-center justify-center p-6">
	<section class="grid max-w-sm justify-items-center gap-4 text-center">
		<LanguagesIcon class="text-muted-foreground size-8" aria-hidden="true" />
		<h1 class="text-xl font-semibold">{text.faceTitle}</h1>
		<p class="text-muted-foreground text-sm leading-relaxed">{text.faceIntro}</p>
		<Button size="lg" disabled={isStarting} onclick={start}>{isStarting ? text.faceStarting : text.faceStart}</Button>
	</section>
</main>
