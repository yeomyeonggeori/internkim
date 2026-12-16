<script lang="ts">
	import { speakerNamerOf, type Interpreter } from '$lib/interpretation/interpretation';
	import { faceTextOf } from '$lib/i18n/interpretation-text';
	import { meetingText } from '$lib/i18n/meeting-text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { cn } from '$lib/utils';

	let { interpreter }: { interpreter: Interpreter } = $props();

	const utterances = $derived(interpreter.utterances);

	const text = createPageText(meetingText);
	const clock = $derived(new Intl.DateTimeFormat(currentLocale.value, { hour: 'numeric', minute: '2-digit' }));
	const nameOfSpeaker = $derived(speakerNamerOf(interpreter.speakers, faceTextOf(currentLocale.value)));
	const continuesFromPrevious = (index: number) => index > 0 && utterances[index - 1].speakerLabel === utterances[index].speakerLabel;
</script>

{#if utterances.length === 0}
	<p class="text-muted-foreground px-1 py-6 text-center text-sm">{text.transcriptEmpty}</p>
{:else}
	<ol class="grid gap-4">
		{#each utterances as utterance, index (utterance.key)}
			{@const continues = continuesFromPrevious(index)}
			<li class={cn('grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-2', continues && '-mt-2')}>
				<time class="text-muted-foreground pt-px text-xs tabular-nums">{continues ? '' : clock.format(utterance.spokenAt)}</time>
				<div class="grid gap-1">
					{#if !continues}
						<p class="text-sm font-medium">{nameOfSpeaker(utterance.speakerLabel)}</p>
					{/if}
					<p class={cn('text-sm leading-relaxed', !utterance.isFinal && 'text-muted-foreground')}>{utterance.text}</p>
					{#if utterance.translation}
						<p class="text-muted-foreground border-border border-l-2 pl-2.5 text-sm leading-relaxed">{utterance.translation}</p>
					{/if}
					{#if utterance.conversions.length > 0}
						<div class="flex flex-wrap gap-1 pl-3">
							{#each utterance.conversions as conversion (conversion.original)}
								<span class="bg-muted rounded-sm px-1.5 py-0.5 text-xs tabular-nums">{conversion.original} → {conversion.converted}</span>
							{/each}
						</div>
					{/if}
				</div>
			</li>
		{/each}
	</ol>
{/if}
