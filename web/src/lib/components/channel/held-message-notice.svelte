<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ClockIcon from '@lucide/svelte/icons/clock';

	let { canDiscard, onDiscard }: { canDiscard: boolean; onDiscard: () => void } = $props();

	const text = createPageText(channelText);
	const labelID = $props.id();
</script>

<div
	role="group"
	aria-labelledby={labelID}
	class="group-data-[align=end]/message:self-end flex w-fit items-center gap-1 text-xs"
>
	<ClockIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
	<span id={labelID} class="text-muted-foreground">{text.sendHeldForCompanyComputer}</span>
	{#if canDiscard}
		<Button variant="ghost" size="sm" onclick={onDiscard}>{text.discardFailedMessage}</Button>
	{/if}
</div>
