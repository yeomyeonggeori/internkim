<script lang="ts">
	import UserIcon from '@lucide/svelte/icons/user';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { ChoiceCardOption, ChoiceFooter } from './choice-card';

	let { footer, onChoose }: { footer: ChoiceFooter; onChoose: (option: ChoiceCardOption) => void } = $props();

	const text = createPageText(channelText);

	function askedOf(askedName: string): string {
		return askedName === '' ? text.choiceAskedOfSomeone : text.choiceAskedOf.replace('{name}', askedName);
	}
</script>

<div class="-mx-3 -mb-2 mt-2 min-w-56 border-t border-foreground/10" data-slot="choice-card">
	{#if footer.kind === 'choosing' && footer.card.layout === 'pair'}
		<div class="grid grid-cols-2">
			{#each footer.card.options as option (option.key)}
				<button
					type="button"
					class={[
						'h-11 text-sm transition-colors hover:bg-foreground/5 focus-visible:bg-foreground/5 focus-visible:outline-none',
						option.isDeclining ? 'text-muted-foreground order-first border-r border-foreground/10' : 'text-primary font-semibold'
					]}
					onclick={() => onChoose(option)}
				>
					{option.label}
				</button>
			{/each}
		</div>
	{:else if footer.kind === 'choosing'}
		<div role="list">
			{#each footer.card.options as option, index (option.key)}
				<div role="listitem" class={[index > 0 && 'border-t border-foreground/10']}>
				<button
					type="button"
					class="flex min-h-11 w-full items-center gap-3 px-3 text-left text-sm transition-colors hover:bg-foreground/5 focus-visible:bg-foreground/5 focus-visible:outline-none"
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
	{:else}
		<p class="text-muted-foreground flex h-10 items-center gap-1.5 px-3 text-sm">
			<UserIcon class="size-3.5 shrink-0" aria-hidden="true" />
			{askedOf(footer.askedName)}
		</p>
	{/if}
</div>
