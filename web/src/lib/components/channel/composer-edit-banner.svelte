<script lang="ts">
	import * as InputGroup from '$lib/components/ui/input-group/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import XIcon from '@lucide/svelte/icons/x';

	let { originalText, onCancel }: { originalText: string; onCancel: () => void } = $props();

	const text = createPageText(channelText);
	const firstLine = $derived(originalText.trim().split('\n')[0] ?? '');
</script>

<InputGroup.Addon align="block-start" class="composer-edit-banner">
	<div class="flex w-full min-w-0 items-center gap-2">
		<div class="min-w-0 flex-1">
			<p class="text-foreground font-semibold">{text.editingMessage}</p>
			<p class="truncate font-normal">{firstLine}</p>
		</div>
		<InputGroup.Button type="button" variant="ghost" size="icon-sm" aria-label={text.cancel} onclick={onCancel}>
			<XIcon />
		</InputGroup.Button>
	</div>
</InputGroup.Addon>
