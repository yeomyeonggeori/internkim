<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { LinkPreview } from '$lib/messenger/messenger-api';
	import { answeredLinkPreviewOf, linkPreviewOf } from '$lib/messenger/link-previews';
	import { isSupabaseConfigured } from '$lib/supabase';
	import { firstLinkIn, textWithoutClosingLink } from './channel-link';
	import ChannelLinkCard from './channel-link-card.svelte';

	let {
		text,
		mustShowBubble,
		bubble,
		time
	}: { text: string; mustShowBubble: boolean; bubble: Snippet<[string]>; time: Snippet } = $props();

	const url = $derived(firstLinkIn(text));
	let arrived = $state<{ url: string; preview: LinkPreview | null }>();
	const preview = $derived(arrived?.url === url ? arrived.preview : answeredLinkPreviewOf(url));
	const shownText = $derived(preview ? textWithoutClosingLink(text, url) : text);
	const isBubbleShown = $derived(shownText !== '' || mustShowBubble);

	$effect(() => {
		const asked = url;
		if (!asked || !isSupabaseConfigured()) return;
		void linkPreviewOf(asked)
			.catch(() => null)
			.then((found) => {
				if (asked === url) arrived = { url: asked, preview: found };
			});
	});
</script>

{#if isBubbleShown}
	{@render bubble(shownText)}
{/if}
{#if preview}
	<div class="relative w-full max-w-[min(70%,20rem)] self-start group-data-[align=end]/message:self-end">
		<ChannelLinkCard {preview} />
		{#if !isBubbleShown}{@render time()}{/if}
	</div>
{/if}
