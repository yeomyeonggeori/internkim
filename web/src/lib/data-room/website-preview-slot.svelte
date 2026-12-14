<script lang="ts">
	import ChannelLinkCard from '$lib/components/channel/channel-link-card.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import type { LinkPreview } from '$lib/messenger/messenger-api';

	let { preview }: { preview: LinkPreview | null } = $props();
	const reservesPicture = $derived(!preview || Boolean(preview.imageURL || preview.video));
</script>

<div class="grid *:col-start-1 *:row-start-1" aria-busy={!preview}>
	{#if reservesPicture}
		<div aria-hidden="true" class="w-full max-w-[min(70%,20rem)]">
			<div class="aspect-[1.91/1]"></div>
			<div class="h-27.5"></div>
		</div>
	{/if}
	{#if preview}<ChannelLinkCard {preview} />{:else}<Skeleton class="w-full max-w-[min(70%,20rem)] rounded-lg" />{/if}
</div>
