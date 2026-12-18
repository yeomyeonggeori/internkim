<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { SendRefusal } from './outgoing-messages.svelte';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';

	let {
		refusal,
		isUnanswered = false,
		onRetry,
		onDiscard
	}: { refusal?: SendRefusal; isUnanswered?: boolean; onRetry: () => void; onDiscard: () => void } = $props();

	const text = createPageText(channelText);
	const labelID = $props.id();
	const labelOfRefusal = $derived({ size: text.sendTooLarge, type: text.sendTypeRefused, blocked: text.sendBlocked });
	const label = $derived(refusal ? labelOfRefusal[refusal] : isUnanswered ? text.sendUnanswered : text.sendFailed);
</script>

<div
	role="group"
	aria-labelledby={labelID}
	class="group-data-[align=end]/message:self-end flex w-fit items-center gap-1 text-xs"
>
	<CircleAlertIcon class="text-destructive size-4 shrink-0" aria-hidden="true" />
	<span id={labelID} class="text-destructive">{label}</span>
	{#if !refusal}
		<Button variant="ghost" size="sm" onclick={onRetry}>{text.sendAgain}</Button>
	{/if}
	<Button variant="ghost" size="sm" onclick={onDiscard}>{text.discardFailedMessage}</Button>
</div>
