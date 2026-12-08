<script lang="ts">
	import HashIcon from '@lucide/svelte/icons/hash';
	import LockIcon from '@lucide/svelte/icons/lock';
	import { messengerInboxText } from '$lib/i18n/messenger-inbox-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { InboxPlace } from './messenger-inbox-place';

	let { place, go }: { place: InboxPlace; go: () => void } = $props();

	const text = createPageText(messengerInboxText);
</script>

<button type="button" class="hover:bg-accent inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold" onclick={go}>
	{#if place.kind === 'direct'}
		<span class="truncate">{text.directFrom} {place.personName}</span>
	{:else}
		<span class="shrink-0">{place.kind === 'thread' ? text.threadIn : text.channelIn}</span>
		{#if place.isPrivate}
			<LockIcon class="text-muted-foreground size-3.5 shrink-0" />
		{:else}
			<HashIcon class="text-muted-foreground size-3.5 shrink-0" />
		{/if}
		<span class="truncate">{place.channelName}</span>
	{/if}
</button>
