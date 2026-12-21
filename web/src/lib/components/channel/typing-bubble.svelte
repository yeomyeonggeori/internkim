<script lang="ts">
	import * as Bubble from '$lib/components/ui/bubble/index.js';
	import TypingDots from './typing-dots.svelte';
	import type { MessagePresentation } from './message-presentation';

	let { label, presentation = 'bubble' }: { label: string; presentation?: MessagePresentation } = $props();
</script>

{#if presentation === 'document'}
	<div role="status" aria-label={label} class="flex py-2">
		<TypingDots />
	</div>
{:else}
	<Bubble.Root variant="muted">
		<Bubble.Content role="status" aria-label={label} class="py-2.5">
			<TypingDots />
		</Bubble.Content>
	</Bubble.Root>
{/if}
