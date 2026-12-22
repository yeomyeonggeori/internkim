<script lang="ts">
	import SvelteMarkdown from '@humanspeak/svelte-markdown';
	import { setContext } from 'svelte';
	import ChannelCode from './channel-code.svelte';
	import ChannelFold from './channel-fold.svelte';
	import ChannelFoldSummary from './channel-fold-summary.svelte';
	import ChannelMentionText from './channel-mention-text.svelte';
	import ChannelTable from './channel-table.svelte';
	import { mentionLabelsContext, type MentionLabel } from '$lib/messenger/mention-text';
	import { markdownKeepingBlankLines } from '$lib/messenger/message-blank-lines';

	let { source, mentionLabels = [] }: { source: string; mentionLabels?: MentionLabel[] } = $props();

	setContext(mentionLabelsContext, () => mentionLabels);

	const shown = $derived(markdownKeepingBlankLines(source));
	const htmlRenderers = { details: ChannelFold, summary: ChannelFoldSummary };
</script>

<SvelteMarkdown
	source={shown}
	options={{ breaks: true, gfm: true }}
	renderers={{ code: ChannelCode, table: ChannelTable, rawtext: ChannelMentionText, html: htmlRenderers }}
/>
