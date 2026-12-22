<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Bubble from '$lib/components/ui/bubble/index.js';
	import type { MentionLabel } from '$lib/messenger/mention-text';
	import ChannelMessageBody from './channel-message-body.svelte';
	import type { MessagePresentation } from './message-presentation';

	let {
		mine,
		source,
		mentionLabels = [],
		presentation = 'bubble',
		footer,
		children
	}: {
		mine: boolean;
		source: string;
		mentionLabels?: MentionLabel[];
		presentation?: MessagePresentation;
		footer?: Snippet;
		children?: Snippet;
	} = $props();
</script>

{#if presentation === 'document'}
	<div class="grid w-full min-w-0 grid-cols-1 gap-2">
		<div class="chat-markdown prose prose-base dark:prose-invert max-w-none leading-7">
			<ChannelMessageBody {source} {mentionLabels} />
		</div>
		{@render footer?.()}
		{@render children?.()}
	</div>
{:else}
	<Bubble.Root variant={mine ? 'default' : 'muted'} class="max-w-[min(80%,32rem)]">
		<Bubble.Content>
			<div class="chat-markdown prose prose-sm dark:prose-invert max-w-none">
				<ChannelMessageBody {source} {mentionLabels} />
			</div>
			{@render footer?.()}
		</Bubble.Content>
		{@render children?.()}
	</Bubble.Root>
{/if}

<style>
	.chat-markdown {
		overflow-wrap: anywhere;
		word-break: keep-all;
	}
	.chat-markdown,
	.chat-markdown :global(*) {
		color: inherit;
	}
	.chat-markdown :global(p:first-child) {
		margin-top: 0;
	}
	.chat-markdown :global(p:last-child) {
		margin-bottom: 0;
	}
	.chat-markdown :global(blockquote) {
		font-style: normal;
	}
	.chat-markdown :global(blockquote p::before),
	.chat-markdown :global(blockquote p::after) {
		content: none;
	}
	.chat-markdown :global(img) {
		display: inline-block;
		height: 1.4em;
		width: auto;
		margin: 0;
		vertical-align: text-bottom;
	}
</style>
