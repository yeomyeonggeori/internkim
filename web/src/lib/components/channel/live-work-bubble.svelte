<script lang="ts">
	import * as Bubble from '$lib/components/ui/bubble/index.js';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import CheckIcon from '@lucide/svelte/icons/check';
	import XIcon from '@lucide/svelte/icons/x';
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import { Button } from '$lib/components/ui/button';
	import type { ShownStep } from '$lib/messenger/agent-work';
	import TypingDots from './typing-dots.svelte';
	import { settleSize, stepArrival } from './bubble-resize';
	import type { MessagePresentation } from './message-presentation';

	type Screen = { href: string; label: string };

	let {
		steps,
		label,
		screen,
		presentation = 'bubble'
	}: { steps: ShownStep[]; label: string; screen?: Screen; presentation?: MessagePresentation } = $props();

	let content = $state<HTMLElement | null>(null);

	$effect(() => {
		if (content) return settleSize(content);
	});
</script>

{#snippet workRecord()}
	{#if steps.length > 0}
		<div class="grid gap-1">
			{#each steps as step, index (index)}
				<div
					in:stepArrival|global
					data-status={step.status}
					class="text-muted-foreground data-[status=in_progress]:text-foreground flex min-w-0 items-center gap-2 font-mono text-xs"
				>
					{#if step.status === 'in_progress'}
						<LoaderCircleIcon class="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
					{:else if step.status === 'completed'}
						<CheckIcon class="text-brand size-3.5 shrink-0" />
					{:else}
						<XIcon class="text-destructive size-3.5 shrink-0" />
					{/if}
					<span class="truncate">{step.title}</span>
				</div>
			{/each}
		</div>
	{/if}
	{#if screen}
		<Button variant="outline" size="xs" href={screen.href} class="justify-self-start">
			<MonitorIcon data-icon="inline-start" />
			{screen.label}
		</Button>
	{/if}
	{#if steps.length === 0}
		<TypingDots />
	{/if}
{/snippet}

{#if presentation === 'document'}
	<div bind:this={content} role="status" aria-label={label} class="grid gap-1.5 py-1.5">
		{@render workRecord()}
	</div>
{:else}
	<Bubble.Root variant="muted" class="max-w-[min(80%,32rem)]">
		<Bubble.Content bind:ref={content} role="status" aria-label={label} class="grid gap-1.5 py-2.5">
			{@render workRecord()}
		</Bubble.Content>
	</Bubble.Root>
{/if}
