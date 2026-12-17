<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import type { RedirectRequirement } from '$lib/browser-handoff/handoff-api';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import PlugIcon from '@lucide/svelte/icons/plug';
	import XIcon from '@lucide/svelte/icons/x';
	import { handoffText } from './text';

	let {
		redirect,
		expiresText,
		isFinishing,
		onAbandon
	}: {
		redirect: RedirectRequirement;
		expiresText: string;
		isFinishing: boolean;
		onAbandon: () => void;
	} = $props();

	const text = createPageText(handoffText);
</script>

<section class="flex w-full max-w-sm flex-col gap-6">
	<header class="flex flex-col gap-2">
		<h1 class="flex items-center gap-2 text-lg font-semibold"><PlugIcon class="size-5 shrink-0" />{text.redirectTitle.replace('{server}', redirect.server)}</h1>
		<p class="text-sm">{text.redirectDescription.replaceAll('{host}', redirect.host)}</p>
		<p class="flex items-center gap-1 text-xs text-muted-foreground"><ClockIcon class="size-3" />{expiresText}</p>
	</header>
	{#if redirect.scopes.length > 0}
		<div class="flex flex-col gap-1.5">
			<h2 class="text-sm font-medium">{text.redirectScopes}</h2>
			<ul class="flex flex-col gap-1 font-mono text-xs break-all text-muted-foreground">
				{#each redirect.scopes as scope (scope)}
					<li>{scope}</li>
				{/each}
			</ul>
		</div>
	{/if}
	<div class="flex justify-end gap-2">
		<Button variant="outline" size="sm" disabled={isFinishing} onclick={onAbandon}>
			<XIcon data-icon="inline-start" />
			{text.abandon}
		</Button>
		<Button size="sm" href={redirect.authorizationURL} disabled={isFinishing}>
			<ExternalLinkIcon data-icon="inline-start" />
			{text.redirectContinue.replace('{host}', redirect.host)}
		</Button>
	</div>
</section>
