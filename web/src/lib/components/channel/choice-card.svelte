<script lang="ts">
	import UserIcon from '@lucide/svelte/icons/user';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { ChoiceCardOption, ChoiceFooter } from './choice-card';
	import type { MessagePresentation } from './message-presentation';

	let {
		footer,
		presentation = 'bubble',
		onChoose
	}: { footer: ChoiceFooter; presentation?: MessagePresentation; onChoose: (option: ChoiceCardOption) => void } = $props();

	const text = createPageText(channelText);

	function askedOf(askedName: string): string {
		return askedName === '' ? text.choiceAskedOfSomeone : text.choiceAskedOf.replace('{name}', askedName);
	}
</script>

{#snippet optionRows(options: ChoiceCardOption[], rowClass: string)}
	<div role="list">
		{#each options as option, index (option.key)}
			<div role="listitem" class={[index > 0 && 'border-t border-foreground/10']}>
				<button
					type="button"
					class={['flex min-h-11 w-full items-center gap-3 px-3 text-left transition-colors hover:bg-foreground/5 focus-visible:bg-foreground/5 focus-visible:outline-none', rowClass]}
					onclick={() => onChoose(option)}
				>
					<span class="bg-foreground/10 text-muted-foreground flex size-5 shrink-0 items-center justify-center rounded-full text-xs tabular-nums">{option.position}</span>
					<span class="min-w-0 flex-1 break-words">{option.label}</span>
					{#if option.isRecommended}
						<Badge variant="outline" class="text-primary border-primary/40">{text.choiceRecommended}</Badge>
					{/if}
				</button>
			</div>
		{/each}
	</div>
{/snippet}

{#snippet askedPerson(askedName: string, lineClass: string)}
	<p class={['text-muted-foreground flex items-center gap-1.5 text-sm', lineClass]}>
		<UserIcon class="size-3.5 shrink-0" aria-hidden="true" />
		{askedOf(askedName)}
	</p>
{/snippet}

{#if presentation === 'document'}
	<div class="mt-2" data-slot="choice-card">
		{#if footer.kind === 'askedOf'}
			{@render askedPerson(footer.askedName, '')}
		{:else if footer.card.layout === 'buttons'}
			<div class="flex gap-2">
				{#each footer.card.options as option (option.key)}
					<Button
						variant={option.isDeclining ? 'outline' : 'default'}
						size="lg"
						class={['min-w-20 max-sm:h-11 max-sm:min-w-24', option.isDeclining && 'order-first']}
						onclick={() => onChoose(option)}
					>
						{option.label}
					</Button>
				{/each}
			</div>
		{:else}
			<div class="max-w-md overflow-hidden rounded-lg border">
				{@render optionRows(footer.card.options, 'py-2 text-base')}
			</div>
		{/if}
	</div>
{:else}
	<div class="-mx-3 -mb-2 mt-2 min-w-56 border-t border-foreground/10" data-slot="choice-card">
		{#if footer.kind === 'askedOf'}
			{@render askedPerson(footer.askedName, 'h-10 px-3')}
		{:else if footer.card.layout === 'buttons'}
			<div class="grid auto-cols-fr grid-flow-col">
				{#each footer.card.options as option (option.key)}
					<button
						type="button"
						class={[
							'h-11 text-sm transition-colors hover:bg-foreground/5 focus-visible:bg-foreground/5 focus-visible:outline-none',
							option.isDeclining ? 'text-muted-foreground order-first' : 'text-primary font-semibold border-l border-foreground/10'
						]}
						onclick={() => onChoose(option)}
					>
						{option.label}
					</button>
				{/each}
			</div>
		{:else}
			{@render optionRows(footer.card.options, 'text-sm')}
		{/if}
	</div>
{/if}
