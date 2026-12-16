<script lang="ts">
	import { speakerNamerOf, type Interpreter } from '$lib/interpretation/interpretation';
	import { faceTextOf } from '$lib/i18n/interpretation-text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { cn } from '$lib/utils';

	let { interpreter }: { interpreter: Interpreter } = $props();

	const recent = $derived(interpreter.utterances.slice(-2));
	const nameOfSpeaker = $derived(speakerNamerOf(interpreter.speakers, faceTextOf(currentLocale.value)));
</script>

<div aria-live="polite" class="grid w-full max-w-3xl gap-2 rounded-lg bg-black/70 px-4 py-3 text-white backdrop-blur-sm">
	{#each recent as utterance (utterance.key)}
		<div class="grid gap-0.5">
			<p class="text-[15px] leading-snug">
				<span class="mr-2 text-[13px] font-medium text-white/60">{nameOfSpeaker(utterance.speakerLabel)}</span>
				<span class={cn(!utterance.isFinal && 'text-white/70')}>{utterance.text}</span>
			</p>
			{#if utterance.translation}
				<p class="text-[14px] leading-snug text-white/60">{utterance.translation}</p>
			{/if}
		</div>
	{/each}
</div>
