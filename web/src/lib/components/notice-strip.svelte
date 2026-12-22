<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { Spinner } from '$lib/components/ui/spinner/index.js';
	import type { Notice } from '$lib/components/page-notices.svelte';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let { icon: Icon, title, detail = '', action }: Notice = $props();

	const text = createPageText(appShellText);
</script>

<div
	data-slot="notice"
	role="status"
	class="flex min-h-11 shrink-0 items-center gap-2.5 border-b bg-muted px-4 py-1 text-sm text-foreground"
>
	<Icon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
	<p class="min-w-0 flex-1 break-keep">
		<span class="font-medium">{title}</span>
		{#if detail}<span class="text-muted-foreground">{detail}</span>{/if}
	</p>
	{#if action}
		<Button variant="outline" size="xs" class="shrink-0" disabled={action.isRunning} onclick={() => void action.run()}>
			{#if action.isRunning}<Spinner aria-hidden="true" />{:else}<RefreshCwIcon />{/if}
			{text.retry}
		</Button>
	{/if}
</div>
