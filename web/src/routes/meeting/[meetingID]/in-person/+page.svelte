<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button';
	import FaceToFaceInterpretation from '$lib/components/interpretation/face-to-face-interpretation.svelte';
	import { MeetingRoomInterpreter, type MeetingRoomNotice } from '$lib/meetings/meeting-room.svelte';
	import { companyPathOf, companySlugOf } from '$lib/company-path';
	import { interpretationText } from '$lib/i18n/interpretation-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	const text = createPageText(interpretationText);
	const interpreter = new MeetingRoomInterpreter(page.params.meetingID ?? '', tellNotice);

	onMount(() => {
		if (navigator.userActivation?.hasBeenActive) void start();
		return () => interpreter.end();
	});

	async function start(): Promise<void> {
		try {
			await interpreter.start();
		} catch (failure) {
			console.warn('in-person interpretation did not start', failure);
			toast.error(text.faceStartFailed);
		}
	}

	function tellNotice(notice: MeetingRoomNotice): void {
		if (notice.kind === 'microphone') toast.error(text.faceMicrophoneRefused);
		if (notice.kind === 'unreachable') toast.error(text.faceUnreachable);
		if (notice.kind === 'simultaneous') toast.info(text.faceSimultaneousLater);
		if (notice.kind === 'refused') toast.error(text.faceRefused.replace('{reason}', notice.reason));
	}

	function end(): void {
		interpreter.end();
		if (history.length > 1) history.back();
		else void goto(companyPathOf(companySlugOf(page.url.pathname), '/messenger'));
	}
</script>

<svelte:head>
	<title>{text.faceTitle}</title>
</svelte:head>

<main class="bg-background relative flex h-dvh w-full flex-col">
	<FaceToFaceInterpretation {interpreter} onEnd={end} />
	{#if interpreter.phase === 'idle' || interpreter.phase === 'starting'}
		<div class="bg-background/80 absolute inset-0 flex items-center justify-center backdrop-blur-sm">
			<Button size="lg" disabled={interpreter.phase === 'starting'} onclick={start}>
				{interpreter.phase === 'starting' ? text.faceStarting : text.faceResume}
			</Button>
		</div>
	{:else if interpreter.phase === 'reconnecting'}
		<p class="bg-muted text-muted-foreground absolute top-3 left-1/2 -translate-x-1/2 rounded-md px-3 py-1 text-xs">{text.faceReconnecting}</p>
	{/if}
</main>
